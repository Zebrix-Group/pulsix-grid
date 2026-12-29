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
RESEARCH = {
    "api/research/" + ("ercot" if region == "texas" else region): market["label"]
    for region, market in MARKETS.items()
}
RESEARCH["api/research/caiso-5m"] = "CAISO"
HOURLY = ("pjm", "nyiso", "caiso", "isone")
CODES = [code for group in AREAS.values() for code in group]


def parse(rows, fuel=False):
    # EIA publishes MWh for the hour ending at the UTC period. The average
    # MW for this one-hour interval has the same numerical value.
    data = defaultdict(dict)
    for row in rows:
        code = row["respondent"]
        metric = row["fueltype" if fuel else "type"]
        if code not in CODES or row["value"] is None:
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


class Report:
    def __init__(self, fuel):
        self.fuel = fuel
        self.lock = threading.Lock()
        self.next = 0
        self.cached = ({}, 0, True)

    def read(self):
        with self.lock:
            if time.monotonic() >= self.next:
                try:
                    self.cached = (fetch(self.fuel), int(time.time() * 1000), False)
                except ERRORS:
                    data, checked, _ = self.cached
                    self.cached = (data, checked, True)
                self.next = time.monotonic() + 900
            return self.cached


balance = Report(False)
generation = Report(True)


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
        "national",
        "utilities",
        "utility-rates",
        "utility-wires",
        *(f"utility-areas-{slug}" for slug in AREA_FILES),
    )
}
ROUTES = {
    "api/national": overview,
    "api/carbon": carbon,
    **{"api/" + k: a.snapshot for k, a in ADAPTERS.items()},
}
