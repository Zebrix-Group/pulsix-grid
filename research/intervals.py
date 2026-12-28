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
from readings import california_days, power
from research import engine, regions
from research.engine import HOUR, STEP, clock

FIVE_MINUTE = ("miso", "spp", "caiso", "nyiso")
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
    if region == "caiso":
        return california_days(now)
    if region != "nyiso":
        raise ValueError("Private or unknown region")
    today = datetime.fromtimestamp(now / 1000, EASTERN).date()
    rows = {}
    for day in (today - timedelta(days=1), today):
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
    return regions.prepare_intervals(
        region,
        rows,
        hour,
        regions.observations(list(regions.PAIRS[region].values())),
        regions.forecasts(region, hour),
        None if region == "caiso" else regions.renewable(region, hour),
    )
