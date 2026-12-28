"""Local operator research. None of these routes run on the hosted worker."""

import csv
import io
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import miso
import spp
from forecast import stamp
from market_data import download, number
from research import engine, regions
from research.engine import HOUR, STEP, clock

FIVE_MINUTE = ("miso", "spp", "caiso", "nyiso")
PACIFIC = ZoneInfo("America/Los_Angeles")
EASTERN = ZoneInfo("America/New_York")
MISO = {
    "Coal": "coal",
    "Nuclear": "nuclear",
    "Natural Gas": "gas",
    "Wind": "wind",
    "Solar": "solar",
    "Other": "other",
    "Battery Storage": "storage",
}
NY = {
    "Dual Fuel": "dual",
    "Natural Gas": "gas",
    "Nuclear": "nuclear",
    "Other Fossil Fuels": "fossil",
    "Other Renewables": "renewables",
    "Wind": "wind",
    "Hydro": "hydro",
}
CA = {
    "Solar": "solar",
    "Wind": "wind",
    "Geothermal": "geothermal",
    "Biomass": "biomass",
    "Biogas": "biogas",
    "Small hydro": "hydro",
    "Large Hydro": "hydro",
    "Natural Gas": "gas",
    "Coal": "coal",
    "Nuclear": "nuclear",
    "Other": "other",
    "Batteries": "storage",
}
SPP = {
    "Coal": "coal",
    "Diesel Fuel Oil": "oil",
    "Natural Gas": "gas",
    "Solar": "solar",
    "Wind": "wind",
    "Nuclear": "nuclear",
    "Hydro": "hydro",
    "Waste Heat": "other",
    "Waste Disposal Services": "other",
    "Other": "other",
    "Energy Storage": "storage",
}


def power(raw, mapping):
    # Sum only domestic supply. Split net storage by direction, never include it in generation.
    grouped = defaultdict(float)
    for source, target in mapping.items():
        value = number(raw[source])
        if target == "storage":
            grouped["charge"] += max(0, -value)
            grouped["discharge"] += max(0, value)
        else:
            grouped[target] += max(0, value)
            grouped["total"] += max(0, value)
    return dict(grouped)


def vertical(entries, mapping):
    by_end = defaultdict(dict)
    for end, fuel, mw in entries:
        if fuel == "Imports":
            continue
        if fuel not in mapping or fuel in by_end[end]:
            raise ValueError("Unexpected or duplicate fuel")
        if mw not in ("", None):
            by_end[end][fuel] = mw
    return {
        t: power(group, mapping) for t, group in by_end.items() if group.keys() == mapping.keys()
    }


def midcontinent(doc):
    return vertical(
        (
            (miso.est(r["INTERVALEST"], "%Y-%m-%d %I:%M:%S %p") + STEP, r["CATEGORY"], r["ACT"])
            for r in doc["Fuel"]["Type"]
        ),
        MISO,
    )


def new_york(rows):
    def end(r):
        zone = {"EST": "-0500", "EDT": "-0400"}[r["Time Zone"]]
        dt = datetime.strptime(r["Time Stamp"] + zone, "%m/%d/%Y %H:%M:%S%z")
        if dt.astimezone(EASTERN).tzname() != r["Time Zone"]:
            raise ValueError("Invalid Eastern time")
        return int(dt.timestamp() * 1000)

    return vertical(((end(r), r["Fuel Category"], r["Gen MW"]) for r in rows), NY)


def california(rows, day):
    # A dated file plus the position in the sequence disambiguates both fall-back hours.
    start = int(datetime.combine(day, datetime.min.time(), PACIFIC).timestamp() * 1000)
    data = {}
    for i, r in enumerate(rows):
        t = start + i * STEP
        local = datetime.fromtimestamp(t / 1000, PACIFIC)
        if local.date() != day or local.strftime("%H:%M") != r["Time"]:
            raise ValueError("Out of sequence California intervals")
        if all(r[k] not in ("", None) for k in CA):
            data[t + STEP] = power(r, CA)
    return data


def plains(rows):
    grouped = defaultdict(dict)
    for r in rows:
        end = stamp(r["GMT MKT Interval"]) + STEP
        area = r["BAA"]
        if area not in spp.AREAS or area in grouped[end]:
            raise ValueError("Unexpected SPP area")
        fields = [k + suffix for k in SPP for suffix in (" Market", " Self")]
        if all(r[f] not in ("", None) for f in fields):
            grouped[end][area] = power(
                {k: number(r[k + " Market"]) + number(r[k + " Self"]) for k in SPP}, SPP
            )
    return {
        end: {k: sum(v[k] for v in group.values()) for k in group["SPP"]}
        for end, group in grouped.items()
        if len(group) == 2
    }


def csv_rows(url):
    return csv.DictReader(io.StringIO(download(url, 2000000).decode("utf-8-sig")))


def fetch(region, now):
    if region == "ercot":
        return engine.mix(engine.read(engine.ERCOT + "fuel-mix.json"), now)
    if region == "miso":
        return midcontinent(miso.fetch("FuelMix/Yesterday")) | midcontinent(
            miso.fetch("FuelMix/Today")
        )
    if region == "spp":
        return plains(
            r
            for area in spp.AREAS
            for r in spp.report(f"generation-mix-historical?path=/{area}/GenMix2Hour_{area}.csv")
        )
    if region not in ("caiso", "nyiso"):
        raise ValueError("Private or unknown region")
    today = datetime.fromtimestamp(now / 1000, PACIFIC if region == "caiso" else EASTERN).date()
    rows = {}
    for day in (today - timedelta(days=1), today):
        if region == "caiso":
            url = f"https://www.caiso.com/outlook/history/{day:%Y%m%d}/fuelsource.csv"
            rows.update(california(csv_rows(url), day))
        else:
            url = f"https://mis.nyiso.com/public/csv/rtfuelmix/{day:%Y%m%d}rtfuelmix.csv"
            rows.update(new_york(csv_rows(url)))
    return rows


def series(region, store, now):
    if region not in FIVE_MINUTE:
        raise ValueError("Not an interval experiment")
    path = f"{region}-5m-v1/intervals.json"
    previous = {int(t): v for t, v in (store.read(path) or {}).items()}
    rows = {
        t: r
        for t, r in (fetch(region, now) | previous).items()
        if now - 48 * HOUR < t <= now and t % STEP == 0 and r["total"] > 0
    }
    if not rows or now - max(rows) > 30 * 60000:
        raise ValueError("Stale or missing five-minute generation")
    store.replace(path, rows)
    return rows


def collect(region, store):
    now = clock()
    hour = now // HOUR * HOUR
    rows = series(region, store, now)
    cutoff = max(rows)
    checked = clock()
    # SPP's rolling report initially supplies two hours. Accumulate up to one day.
    times = list(range(max(min(rows), cutoff - 287 * STEP), cutoff + STEP, STEP))
    if len(times) < 18 or sum(t in rows for t in times) < len(times) * 0.95:
        raise ValueError("Insufficient five-minute history")
    ends = [hour + (i + 2) * HOUR for i in range(engine.STEPS)]
    wx = regions.weather(
        region,
        regions.observations(list(regions.PAIRS[region].values())),
        regions.forecasts(region, hour),
        list(range(times[0], ends[-1] + STEP, STEP)),
        cutoff,
        hour,
    )
    renew = regions.renewable(region, hour)
    return rows, {
        "version": region + "-5m-v1",
        "market": regions.eia.MARKETS[region]["label"],
        "source": "Operator 5-minute",
        "sampleMinutes": 5,
        "weights": engine.REVISION,
        "hour": hour,
        "cutoff": cutoff,
        "ends": ends,
        "readAt": clock(),
        "fuelUpdated": checked,
        "isoUpdated": None,
        "renewableSource": regions.RENEWABLES.get(region),
        "iso": [
            dict(zip(("wind", "solar"), renew.get(t, (None, None)), strict=True))
            if region in regions.RENEWABLES
            else {}
            for t in ends
        ],
        "weather": wx,
        "locations": regions.sites(region),
        "inputs": {k: [rows.get(t, {}).get(k) for t in times] for k in rows[cutoff]},
    }
