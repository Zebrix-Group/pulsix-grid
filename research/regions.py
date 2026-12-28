"""Public EIA-930 generation and demand, hourly weather, and aligned renewable forecasts."""

import csv
import io
import json
import statistics
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode
from zipfile import BadZipFile, ZipFile

import eia
import miso
import spp
from forecast import HOUR, NWS, location, stamp
from market_data import ERRORS, download, number
from readings import STEP, california_days
from research.engine import FACTORS, REVISION, SKY, STEPS, clock, read

# Each station pairs with the NWS cell at the named place in its market profile.
PAIRS = {
    "miso": {
        "Minneapolis": "KMSP",
        "Detroit": "KDTW",
        "Indianapolis": "KIND",
        "St. Louis": "KSTL",
        "Little Rock": "KLIT",
        "New Orleans": "KMSY",
        "Des Moines": "KDSM",
    },
    "spp": {
        "Oklahoma City": "KOKC",
        "Kansas City": "KMCI",
        "Omaha": "KOMA",
        "Amarillo": "KAMA",
        "Denver": "KDEN",
        "Fargo": "KFAR",
        "Cheyenne": "KCYS",
    },
    "pjm": {
        "Philadelphia": "KPHL",
        "Pittsburgh": "KPIT",
        "Chicago": "KORD",
        "Columbus": "KCMH",
        "Richmond": "KRIC",
        "Newark": "KEWR",
        "Baltimore": "KBWI",
    },
    "caiso": {
        "Los Angeles": "KLAX",
        "San Francisco": "KSFO",
        "Sacramento": "KSMF",
        "Fresno": "KFAT",
        "San Diego": "KSAN",
        "Redding": "KRDD",
        "Reno": "KRNO",
    },
    "nyiso": {
        "New York": "KJFK",
        "Buffalo": "KBUF",
        "Albany": "KALB",
        "Syracuse": "KSYR",
        "Watertown": "KART",
        "Plattsburgh": "KPBG",
        "Rochester": "KROC",
    },
    "isone": {
        "Boston": "KBOS",
        "Portland": "KPWM",
        "Hartford": "KBDL",
        "Burlington": "KBTV",
        "Bangor": "KBGR",
        "Providence": "KPVD",
        "Concord": "KCON",
    },
}
RENEWABLES = {"miso": "MISO WindSolar", "spp": "SPP MTRF", "caiso": "CAISO OASIS DAM"}
BASIC = {
    "solar": "SUN",
    "wind": "WND",
    "gas": "NG",
    "nuclear": "NUC",
    "hydro": "WAT",
    "other": "OTH",
}
STORAGE = {"miso": ["BAT"], "spp": ["BAT"], "isone": ["BAT", "PS"]}
METAR = "https://aviationweather.gov/api/data/metar?ids="
OASIS = "https://oasis.caiso.com/oasisapi/SingleZip?"


def sites(region):
    profile = json.loads(Path(eia.__file__).with_name(region + ".json").read_bytes())
    return {n: (profile["forecastPoints"][n], *profile["cities"][n]) for n in PAIRS[region]}


def streams(region):
    fuels = dict(BASIC)
    if region != "isone":
        fuels["coal"] = "COL"
    if region not in ("miso", "isone"):
        fuels["oil"] = "OIL"
    if region == "caiso":
        fuels["geothermal"] = "GEO"
    return fuels


def hourly(region, generation, balance, now):
    codes = eia.AREAS[region]
    fuels = streams(region)
    required = [generation.get((c, k), {}) for k in fuels.values() for c in codes]
    ends = set.intersection(*(set(v) for v in required))
    demand = [balance.get((c, "D"), {}) for c in codes]
    rows = {}
    for t in sorted(ends):
        if not now - 96 * HOUR < t <= now:
            continue
        row = {k: sum(max(0, generation[c, code][t]) for c in codes) for k, code in fuels.items()}
        # Optional oil, unknown and co-located resources contribute when reported.
        for (c, code), series in generation.items():
            if (
                c in codes
                and code not in eia.STORAGE
                and code not in fuels.values()
                and t in series
            ):
                row[{"SNB": "solar", "WNB": "wind"}.get(code, "other")] += max(0, series[t])
        total = sum(row.values())
        if not total:
            continue
        row["total"] = total
        if all(t in g for g in demand):
            row["demand"] = sum(g[t] for g in demand)
        storage = [
            generation.get((c, k), {}).get(t) for c in codes for k in STORAGE.get(region, [])
        ]
        if storage and None not in storage:
            row["charge"] = sum(max(0, -x) for x in storage)
            row["discharge"] = sum(max(0, x) for x in storage)
        rows[t] = row
    return rows


def california(data):
    # Exclude other EDAM authorities. Each CAISO hub must be present exactly once.
    hubs = {"NP15", "SP15", "ZP26"}
    values = defaultdict(dict)
    with ZipFile(io.BytesIO(data)) as z:
        files = z.infolist()
        if (
            len(files) != 1
            or files[0].file_size > 3000000
            or not files[0].filename.lower().endswith(".csv")
        ):
            raise ValueError("Unexpected CAISO report")
        for row in csv.DictReader(io.StringIO(z.read(files[0]).decode("utf-8-sig"))):
            hub = row["TRADING_HUB"]
            if (
                hub not in hubs
                or row["MARKET_RUN_ID"] != "DAM"
                or row["XML_DATA_ITEM"] != "RENEW_FCST_DA_MW"
            ):
                continue
            t = stamp(row["INTERVALENDTIME_GMT"])
            if t % HOUR or t - stamp(row["INTERVALSTARTTIME_GMT"]) != HOUR:
                raise ValueError("CAISO interval")
            group = values[t, row["RENEWABLE_TYPE"]]
            if hub in group:
                raise ValueError("Duplicate CAISO hub")
            group[hub] = number(row["MW"])
    return {
        t: tuple(
            sum(v.values()) if v.keys() == hubs else None
            for v in (values.get((t, f), {}) for f in ("Wind", "Solar"))
        )
        for t, _ in values
    }


def renewable(region, hour):
    try:
        if region in ("miso", "spp"):
            return (miso if region == "miso" else spp).forecast("renewable")[1]
        if region == "caiso":
            start = datetime.fromtimestamp(hour / 1000, UTC)
            params = {
                "queryname": "SLD_REN_FCST",
                "version": 1,
                "market_run_id": "DAM",
                "resultformat": 6,
                "startdatetime": start.strftime("%Y%m%dT%H:00-0000"),
                "enddatetime": (start + timedelta(hours=5)).strftime("%Y%m%dT%H:00-0000"),
            }
            return california(download(OASIS + urlencode(params, safe=":,"), 2000000, timeout=12))
    except (*ERRORS, BadZipFile):
        print("Renewables unavailable", region)
    return {}


def observations(stations):
    obs = defaultdict(list)
    # Split below the AWC row cap. Keep observations and forecast vintages separate.
    for i in range(0, len(stations), 3):
        if i:
            time.sleep(1)
        try:
            for r in read(METAR + ",".join(stations[i : i + 3]) + "&format=json&hours=84"):
                if r.get("temp") is None or r.get("wspd") is None or r.get("cover") not in SKY:
                    continue
                obs[r["icaoId"]].append(
                    (r["obsTime"] * 1000, r["temp"], r["wspd"] * 1.852, SKY[r["cover"]])
                )
        except ERRORS:
            continue
    return obs


def forecasts(region, hour):
    points = sites(region)

    def get(name):
        try:
            ends = [hour + i * HOUR for i in range(1, STEPS + 2)]
            return location(name, read(NWS + points[name][0]), ends, clock(), points)
        except ERRORS:
            return None

    with ThreadPoolExecutor(5) as pool:
        return dict(zip(points, pool.map(get, points), strict=True))


def weather(region, obs, points, times, cutoff, hour):
    eligible = {
        n: station
        for n, station in PAIRS[region].items()
        if obs.get(station)
        and points.get(n)
        and all(all(v is not None for v in points[n][k]) for k in FACTORS)
    }
    if len(eligible) < 3:
        return None
    past = {k: [] for k in FACTORS}
    future = {k: [] for k in FACTORS}
    # Bridge EIA reporting lag with observed weather known at issue time.
    for t in times:
        dest = past if t <= cutoff else future
        if t <= hour:
            matches = [
                max((r for r in obs[station] if t - 90 * 60000 <= r[0] <= t), default=None)
                for station in eligible.values()
            ]
            samples = [x[1:] for x in matches if x]
        else:
            i = (t - hour - 1) // HOUR
            samples = [[points[n][k][i] for k in FACTORS] for n in eligible]
        if len(samples) < 3 and t > cutoff:
            return None
        for i, k in enumerate(FACTORS):
            dest[k].append(
                round(statistics.mean(s[i] for s in samples), 2) if len(samples) >= 3 else None
            )
    if any(v.count(None) > len(v) * 0.2 for v in past.values()):
        return None
    return {"past": past, "future": future, "sites": {n: points[n]["updated"] for n in eligible}}


def prepare(region, generation, balance, obs, points, renew, hour, checked):
    rows = hourly(region, generation, balance, checked)
    if not rows or hour - max(rows) > 42 * HOUR:
        raise ValueError("Missing recent hourly generation")
    cutoff = max(rows)
    times = list(range(cutoff - 35 * HOUR, cutoff + HOUR, HOUR))
    features = ["total", *streams(region), "demand"]
    if region in STORAGE:
        features += ["charge", "discharge"]
    inputs = {k: [rows.get(t, {}).get(k) for t in times] for k in features}
    # Never replace absent data with zeros. Skip intermittent optional series.
    inputs = {k: v for k, v in inputs.items() if v[-1] is not None and v.count(None) <= 6}
    if not {"total", *streams(region)} <= inputs.keys():
        raise ValueError("Incomplete fuel history")
    ends = [hour + (i + 2) * HOUR for i in range(STEPS)]
    wx = weather(region, obs, points, list(range(times[0], ends[-1] + HOUR, HOUR)), cutoff, hour)
    df = eia.series(balance, region, "DF", checked)
    iso = [
        {
            "demand": df.get(t),
            **(
                dict(zip(("wind", "solar"), renew.get(t, (None, None)), strict=True))
                if region in RENEWABLES
                else {}
            ),
        }
        for t in ends
    ]
    return rows, {
        "version": region + "-v1",
        "market": eia.MARKETS[region]["label"],
        "weights": REVISION,
        "hour": hour,
        "cutoff": cutoff,
        "ends": ends,
        "readAt": clock(),
        "isoUpdated": None,
        "fuelUpdated": checked,
        "iso": iso,
        "weather": wx,
        "inputs": inputs,
        "locations": sites(region),
        "source": "EIA-930",
        "renewableSource": RENEWABLES.get(region),
    }


def collect_all(regions, trial=False):
    hour = clock() // HOUR * HOUR
    try:
        generation = eia.fetch(True)
        balance = eia.fetch(False)
    except ERRORS:
        raise RuntimeError("Public EIA reports unavailable") from None
    checked = clock()
    stations = list(dict.fromkeys(st for m in regions for st in PAIRS[m].values()))
    with ThreadPoolExecutor(2) as pool:
        obs = pool.submit(observations, stations)
        points = {m: forecasts(m, hour) for m in regions}
        renew = {m: renewable(m, hour) for m in regions}
        reports = obs.result()
    for m in regions:
        try:
            yield m, prepare(m, generation, balance, reports, points[m], renew[m], hour, checked)
        except ERRORS as exc:
            print("Skipped", m, type(exc).__name__)

    if trial and "caiso" in regions:
        try:
            now = clock()
            rows = {t: r for t, r in california_days(now).items() if t <= now and r["total"] > 0}
            if not rows or now - max(rows) > 1800000:
                raise ValueError("California data delayed")
            yield "caiso-5m", prepare_intervals("caiso", rows, hour, reports, points["caiso"], None)
        except ERRORS as exc:
            print("Skipped California trial", type(exc).__name__)


def prepare_intervals(region, rows, hour, reports, points, renew):
    cutoff = max(rows)
    checked = clock()
    # SPP's rolling report initially supplies two hours. Accumulate up to one day.
    times = list(range(max(min(rows), cutoff - 287 * STEP), cutoff + STEP, STEP))
    if len(times) < 18 or sum(t in rows for t in times) < len(times) * 0.95:
        raise ValueError("Insufficient five-minute history")
    ends = [hour + (i + 2) * HOUR for i in range(STEPS)]
    wx = weather(
        region,
        reports,
        points,
        list(range(times[0], ends[-1] + STEP, STEP)),
        cutoff,
        hour,
    )
    return rows, {
        "version": region + "-5m-v1",
        "market": eia.MARKETS[region]["label"],
        "source": "Operator 5-minute",
        "sampleMinutes": 5,
        "weights": REVISION,
        "hour": hour,
        "cutoff": cutoff,
        "ends": ends,
        "readAt": clock(),
        "fuelUpdated": checked,
        "isoUpdated": None,
        "renewableSource": RENEWABLES.get(region) if renew is not None else None,
        "iso": [
            dict(zip(("wind", "solar"), renew.get(t, (None, None)), strict=True))
            if renew is not None and region in RENEWABLES
            else {}
            for t in ends
        ],
        "weather": wx,
        "locations": sites(region),
        "inputs": {k: [rows.get(t, {}).get(k) for t in times] for k in rows[cutoff]},
    }
