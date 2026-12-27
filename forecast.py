"""On-demand ERCOT hour-ending forecasts and sampled NWS grid forecasts."""

import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import miso

HOUR = 3_600_000
ERCOT = "https://www.ercot.com/api/1/services/read/dashboards/"
NWS = "https://api.weather.gov/gridpoints/"
# NWS /points lookups for fixed public locations, independent of viewer location.
SITES = {
    "Dallas": ("FWD/89,104", -96.80, 32.78),
    "Houston": ("HGX/63,95", -95.37, 29.76),
    "Austin": ("EWX/156,91", -97.74, 30.27),
    "San Antonio": ("EWX/127,54", -98.49, 29.42),
    "Corpus Christi": ("CRP/110,34", -97.40, 27.80),
    "Midland": ("MAF/123,133", -102.08, 32.00),
    "Abilene": ("SJT/104,98", -99.73, 32.45),
}


def stamp(iso):
    dt = datetime.fromisoformat(iso)
    if dt.tzinfo is None:
        raise ValueError("Missing UTC offset")
    return int(dt.timestamp() * 1000)


def optional(value, low=0, high=250000):
    return value if type(value) in (int, float) and low <= value <= high else None


def grid(doc, demand, now):
    updated = stamp(doc["lastUpdated"])
    if not -300000 <= now - updated <= (1 if demand else 3) * HOUR:
        raise ValueError("Expired grid forecast")
    if demand:
        rows = {r["epoch"]: optional(r.get("forecastedDemand"), 1) for r in doc["forecast"]}
        # At the end of the current day, use only forecast rows on the hour.
        rows.update(
            {
                r["epoch"]: optional(r.get("demand"), 1)
                for r in doc["data"]
                if r["forecast"] == 1 and r["epoch"] % HOUR == 0
            }
        )
    else:
        rows = {
            r["epoch"]: (optional(r.get("stwpf")), optional(r.get("stppf")))
            for day in ("currentDay", "nextDay")
            for r in doc.get(day, {}).get("data", {}).values()
        }
    return updated, rows


def intervals(field, unit, low, high):
    if field.get("uom") != unit:
        return
    for row in field.get("values", []):
        start, _, duration = row["validTime"].partition("/")
        match = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?", duration)
        value = optional(row.get("value"), low, high)
        if not match or value is None:
            continue
        days, hours, minutes = (int(n or 0) for n in match.groups())
        t = stamp(start)
        yield t, t + (days * 24 + hours) * HOUR + minutes * 60000, value


def location(name, doc, ends, now, locations=SITES):
    p = doc["properties"]
    updated = stamp(p["updateTime"])
    if not -300000 <= now - updated <= 18 * HOUR:
        raise ValueError("Expired point forecast")
    fields = {}
    for key, unit, lo, hi in [
        ("temperature", "wmoUnit:degC", -80, 70),
        ("windSpeed", "wmoUnit:km_h-1", 0, 500),
        ("windGust", "wmoUnit:km_h-1", 0, 500),
        ("skyCover", "wmoUnit:percent", 0, 100),
        ("probabilityOfThunder", None, 0, 100),
    ]:
        series = list(intervals(p.get(key) or {}, unit, lo, hi))
        fields[key] = [
            next((v for a, b, v in series if a <= t - HOUR // 2 < b), None) for t in ends
        ]
    _, lon, lat = locations[name]
    return {"name": name, "coordinates": [lon, lat], "updated": updated, **fields}


def outlook(now, read, errors, midcontinent=False):
    locations = SITES
    sources = ["supply-demand", "combine-wind-solar"]
    if midcontinent:
        locations = {
            name: (cell, *miso.PROFILE["cities"][name])
            for name, cell in miso.PROFILE["forecastPoints"].items()
        }
        sources = ["demand", "renewable"]
    now = int(now * 1000)
    # Keep a spare end so the UI can roll over an hour between cache refreshes.
    ends = [(now // HOUR + k) * HOUR for k in range(1, 26)]

    def source(key):
        try:
            if key in locations:
                return location(
                    key, json.loads(read(NWS + locations[key][0])), ends, now, locations
                )
            if midcontinent:
                return miso.forecast(key)
            return grid(json.loads(read(ERCOT + key + ".json")), key == "supply-demand", now)
        except errors:
            return None

    with ThreadPoolExecutor(max_workers=5) as pool:
        load, renewable, *points = pool.map(source, [*sources, *locations])
    demand_at, demand = load or (None, {})
    renew_at, renew = renewable or (None, {})
    hours = []
    for t in ends:
        wind, solar = renew.get(t, (None, None))
        hours.append({"end": t, "demand": demand.get(t), "wind": wind, "solar": solar})
    sites = [site for site in points if site]
    if not sites and not load and not renewable:
        raise ValueError("No forecast providers")
    return {
        "hours": hours,
        "sites": sites,
        "expected": len(locations),
        "demandUpdated": demand_at,
        "renewablesUpdated": renew_at,
    }
