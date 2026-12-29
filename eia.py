"""Shared hourly EIA-930 reports. Only server-configured respondents can be queried."""

import json
import os
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlencode

from market_data import ERRORS, HOUR, download, number

MARKETS = json.loads(Path(__file__).with_name("markets.json").read_bytes())
AREAS = {k: v["codes"] for k, v in MARKETS.items()} | {"national": ["US48"]}
# No hourly reports or market prices exist for these. They have maps and weather only.
STATES = ("alaska", "hawaii")
RESEARCH = {
    "api/research/" + ("ercot" if region == "texas" else region): market["label"]
    for region, market in MARKETS.items()
}
RESEARCH["api/research/caiso-5m"] = "CAISO"
HOURLY = ("pjm", "nyiso", "caiso", "isone")
CODES = [code for group in AREAS.values() for code in group]
# Balancing authorities outside the seven markets that report generation by fuel.
NEIGHBORS = [
    "AECI",
    "AVA",
    "AVRN",
    "AZPS",
    "BANC",
    "BHBA",
    "BPAT",
    "CHPD",
    "CPLE",
    "CPLW",
    "DEAA",
    "DOPD",
    "DUK",
    "EPE",
    "FMPP",
    "FPC",
    "FPL",
    "GCPD",
    "GRID",
    "GVL",
    "GWA",
    "HST",
    "IID",
    "IPCO",
    "JEA",
    "LDWP",
    "LGEE",
    "NEVP",
    "NWMT",
    "PACE",
    "PACW",
    "PGE",
    "PNM",
    "PSCO",
    "PSEI",
    "SC",
    "SCEG",
    "SCL",
    "SEC",
    "SEPA",
    "SIKE",
    "SOCO",
    "SPA",
    "SRP",
    "TAL",
    "TEC",
    "TEPC",
    "TIDC",
    "TPWR",
    "TVA",
    "WALC",
    "YAD",
]


def parse(rows, fuel=False, codes=CODES):
    # EIA publishes MWh for the hour ending at the UTC period. The average
    # MW for this one-hour interval has the same numerical value.
    data = defaultdict(dict)
    for row in rows:
        code = row["respondent"]
        metric = row["fueltype" if fuel else "type"]
        if code not in codes or row["value"] is None:
            continue
        if row["value-units"] != "megawatthours":
            raise ValueError("Unexpected EIA units")
        t = datetime.strptime(row["period"], "%Y-%m-%dT%H").replace(tzinfo=UTC)
        data[code, metric][int(t.timestamp() * 1000)] = number(row["value"])
    if not data:
        raise ValueError("No hourly reports")
    return dict(data)


def fetch(fuel):
    route = "fuel-type-data" if fuel else "region-data"
    params = {
        "api_key": os.environ.get("EIA_API_KEY") or "DEMO_KEY",
        "frequency": "hourly",
        "data[0]": "value",
        "sort[0][column]": "period",
        "sort[0][direction]": "desc",
        "length": 5000 if fuel else 4000,
        "facets[respondent][]": CODES,
    }
    # Wind, solar and intensity share the full fuel response and its cache.
    url = f"https://api.eia.gov/v2/electricity/rto/{route}/data/?" + urlencode(params, doseq=True)
    return parse(json.loads(download(url, 3_000_000, timeout=8))["response"]["data"], fuel)


def fetch_neighbors():
    """Hourly generation by fuel in the other balancing authorities."""
    params = {
        "api_key": os.environ.get("EIA_API_KEY") or "DEMO_KEY",
        "frequency": "hourly",
        "data[0]": "value",
        "start": datetime.fromtimestamp(time.time() - 52 * 3600, UTC).strftime("%Y-%m-%dT%H"),
        "sort[0][column]": "period",
        "sort[0][direction]": "desc",
        "sort[1][column]": "respondent",
        "sort[1][direction]": "asc",
        "sort[2][column]": "fueltype",
        "sort[2][direction]": "asc",
        "length": 5000,
        "facets[respondent][]": NEIGHBORS,
    }
    rows = []
    # A day of reports with its usual lag takes two or three pages.
    for page in range(4):
        query = urlencode(params | {"offset": 5000 * page}, doseq=True)
        url = "https://api.eia.gov/v2/electricity/rto/fuel-type-data/data/?" + query
        body = json.loads(download(url, 3_000_000, timeout=8))["response"]
        rows += body["data"]
        if len(rows) >= int(body["total"]) or not body["data"]:
            break
    return parse(rows, True, NEIGHBORS)


class Report:
    def __init__(self, fuel, neighbors=False):
        self.fuel = fuel
        self.neighbors = neighbors
        self.lock = threading.Lock()
        self.next = 0
        self.retry = 60
        self.cached = ({}, 0, True)

    def read(self):
        with self.lock:
            if time.monotonic() >= self.next:
                try:
                    data = fetch_neighbors() if self.neighbors else fetch(self.fuel)
                    self.cached = (data, int(time.time() * 1000), False)
                    wait, self.retry = 900, 60
                except ERRORS:
                    data, checked, _ = self.cached
                    self.cached = (data, checked, True)
                    wait, self.retry = self.retry, min(900, self.retry * 2)
                self.next = time.monotonic() + wait
            return self.cached


balance = Report(False)
generation = Report(True)
neighbors = Report(True, neighbors=True)


# 2023 US utility-scale lb CO2/kWh from EIA FAQ 74. Convert to g CO2/kWh.
FACTORS = {k: v * 453.59237 for k, v in {"COL": 2.31, "NG": 0.96, "OIL": 2.46}.items()}
STORAGE = {"BAT", "PS", "OES", "UES"}
NONCOMBUSTION = {"WND", "SUN", "WAT", "NUC", "WNB", "SNB"}


def carbon_hours(data, codes, now):
    """Estimate direct fossil CO2 per positive generation kWh, before interchange."""
    mix = defaultdict(lambda: defaultdict(float))
    common = None
    for code in codes:
        fuels = {k: v for (c, k), v in data.items() if c == code and k not in STORAGE}
        # Some authorities do not break out oil or coal every hour. Require
        # their regular streams and keep any intermittent fuel when reported.
        required = {"NG", "SUN", "WND", "WAT", "NUC", "OTH"}
        if code != "ISNE":
            required.add("COL")
        if code not in {"ISNE", "ERCO", "MISO"}:
            required.add("OIL")
        if code in {"CISO", "US48"}:
            required.add("GEO")
        if not required <= fuels.keys():
            return []
        ends = set.intersection(*(set(fuels[k]) for k in required))
        common = ends if common is None else common & ends
        for t in ends:
            for k, readings in fuels.items():
                mix[t][k] += max(0, readings.get(t, 0))

    result = []
    for t in sorted(common or ()):
        if not now - 96 * HOUR < t <= now:
            continue
        row = mix[t]
        mwh = sum(row.values())
        unknown = sum(v for k, v in row.items() if k not in FACTORS and k not in NONCOMBUSTION)
        if not mwh or mwh == unknown:
            continue
        kg = sum(v * FACTORS.get(k, 0) for k, v in row.items())
        result.append(
            {
                "end": t,
                "intensity": round(kg / mwh, 2),
                "generationMWh": mwh,
                "estimatedKg": round(kg, 2),
                "unmodeledMWh": unknown,
                "fossilMWh": sum(row[k] for k in FACTORS),
            }
        )
    return result[-48:]


def carbon():
    data, checked, error = generation.read()
    now = int(time.time() * 1000)
    return {
        "checked": checked,
        "error": error,
        "units": "gCO2/kWh",
        "method": "EIA-930 positive generation, US 2023 fossil factors",
        "areas": {k: carbon_hours(data, codes, now) for k, codes in AREAS.items()},
    }


def series(data, region, metric, now):
    # SPP covers two balancing authorities. Require identical hour ends.
    groups = [data.get((code, metric), {}) for code in AREAS[region]]
    ends = set.intersection(*(set(g) for g in groups))
    return {
        t: sum(g[t] for g in groups)
        for t in sorted(ends)
        if now - 48 * HOUR < t <= now + (25 * HOUR if metric == "DF" else 0)
    }


def overview():
    data, checked, error = balance.read()
    now = int(time.time() * 1000)
    return {
        "checked": checked,
        "error": error,
        "areas": {k: list(series(data, k, "D", now).items()) for k in AREAS},
    }


def output():
    """Reported generation by fuel in each balancing authority, over one day."""
    with ThreadPoolExecutor(2) as pool:
        task = pool.submit(neighbors.read)
        data, checked, error = generation.read()
        rest, _, failed = task.result()
    now = int(time.time() * 1000)
    areas = defaultdict(lambda: defaultdict(dict))
    for (code, fuel), readings in (data | rest).items():
        if code == "US48":
            continue
        # Some areas report solar and wind with their batteries.
        fuel = {"SNB": "SUN", "WNB": "WND"}.get(fuel, fuel)
        known = areas[code][fuel]
        for t, mw in readings.items():
            if now - 52 * HOUR < t <= now:
                known[t] = known.get(t, 0) + max(0, mw)
    ends = defaultdict(int)
    for fuels in areas.values():
        for t in set().union(*fuels.values()):
            ends[t] += 1
    # Areas report on different schedules. End the day where most have reported.
    hours = sorted(t for t, n in ends.items() if n >= 0.8 * len(areas))[-24:]
    return {
        "checked": checked,
        "error": error or failed,
        "hours": hours,
        "areas": {
            code: {
                fuel: [None if t not in v else round(v[t]) for t in hours]
                for fuel, v in sorted(fuels.items())
                if any(t in v for t in hours)
            }
            for code, fuels in sorted(areas.items())
        },
    }


class Hourly:
    def __init__(self, region):
        self.region = region
        self.PROFILE = json.loads(Path(__file__).with_name(region + ".json").read_bytes())

    def forecast(self, key):
        if key != "demand":
            return None, {}
        data, checked, error = balance.read()
        if error:
            return None, {}
        return checked, series(data, self.region, "DF", int(time.time() * 1000))

    def snapshot(self):
        with ThreadPoolExecutor(2) as pool:
            task = pool.submit(generation.read)
            data, _, error = balance.read()
            fuel, _, fuel_error = task.result()
        now = int(time.time() * 1000)

        def feed(values, failed):
            return {
                "updated": max(values, default=0),
                "series": sorted(values.items()),
                "error": failed or not values,
            }

        wind = series(fuel, self.region, "WND", now)
        solar = series(fuel, self.region, "SUN", now)
        return {
            **{
                name: feed(series(data, self.region, key, now), error)
                for name, key in (("demand", "D"), ("netGeneration", "NG"), ("interchange", "TI"))
            },
            "fuel": feed({t: [wind[t], solar[t]] for t in wind.keys() & solar.keys()}, fuel_error),
        }


ADAPTERS = {k: Hourly(k) for k in HOURLY}
EXAMPLES = {f"api/{k}/examples": k for k in HOURLY}
AREA_FILES = [
    "ak",
    "al",
    "ar",
    "az",
    "ca",
    "co",
    "ct",
    "dc",
    "de",
    "fl",
    "ga",
    "hi",
    "ia",
    "id",
    "il",
    "in",
    "ks",
    "ky",
    "la",
    "ma",
    "md",
    "me",
    "mi",
    "mn",
    "mo",
    "ms",
    "mt",
    "nc",
    "nd",
    "ne",
    "nh",
    "nj",
    "nm",
    "nv",
    "ny",
    "oh",
    "ok",
    "or",
    "pa",
    "ri",
    "sc",
    "sd",
    "tn",
    "tx",
    "ut",
    "va",
    "vt",
    "wa",
    "wi",
    "wv",
    "wy",
    "us",
]
MAPS = {
    f"data/{region}.json"
    for region in (
        *MARKETS,
        *STATES,
        "national",
        "utilities",
        "utility-rates",
        "utility-wires",
        "plant-fuels",
        *(f"utility-areas-{slug}" for slug in AREA_FILES),
    )
}
ROUTES = {
    "api/national": overview,
    "api/output": output,
    "api/carbon": carbon,
    **{"api/" + k: a.snapshot for k, a in ADAPTERS.items()},
}
