"""Read-only, attributed five-minute generation for two fixed public sources."""

import csv
import io
import json
import math
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from forecast import ERCOT, HOUR, stamp
from market_data import ERRORS, download, number

PACIFIC = ZoneInfo("America/Los_Angeles")
ROUTES = {"api/readings/ercot": "ercot", "api/readings/caiso": "caiso"}
STEP = HOUR // 12
FUELS = {
    "solar": "Solar",
    "wind": "Wind",
    "gas": "Natural Gas",
    "coal": "Coal and Lignite",
    "nuclear": "Nuclear",
    "hydro": "Hydro",
    "other": "Other",
}
STORAGE = {"discharge": "Power Storage Discharging", "charge": "Power Storage Charging"}
FIELDS = ["total", *FUELS, *STORAGE]


def mix(doc, now):
    rows = {}
    updated = stamp(doc["lastUpdated"])
    if not -60000 <= now - updated <= 20 * 60000:
        raise ValueError("Expired fuel mix")
    for day in doc["data"].values():
        for date, r in day.items():
            t = stamp(date)
            if t > min(now, updated) or t % STEP:
                continue
            values = {k: (r.get(name) or {}).get("gen") for k, name in (FUELS | STORAGE).items()}
            if not all(
                type(x) in (int, float) and math.isfinite(x) and abs(x) < 150000
                for x in values.values()
            ):
                continue
            values["charge"] = abs(values["charge"])
            values["total"] = sum(values[k] for k in FUELS)
            rows[t] = values
    if not rows or now - max(rows) > 20 * 60000:
        raise ValueError("Missing recent generation")
    return rows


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


def california_days(now):
    today = datetime.fromtimestamp(now / 1000, PACIFIC).date()
    rows = {}
    for day in (today - timedelta(days=1), today):
        raw = download(
            f"https://www.caiso.com/outlook/history/{day:%Y%m%d}/fuelsource.csv", 2000000
        )
        rows.update(california(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))), day))
    return rows


def report(region, now):
    if region == "caiso":
        data = california_days(now)
        credit = (
            "Source: California ISO, Today's Outlook · https://www.caiso.com/todays-outlook/supply"
        )
    elif region == "ercot":
        data = mix(json.loads(download(ERCOT + "fuel-mix.json", 6000000)), now)
        credit = "Source: ERCOT public data · https://www.ercot.com/gridmktinfo/dashboards/fuelmix"
    else:
        raise ValueError("Unknown source")
    rows = {t: v for t, v in data.items() if now - 24 * HOUR < t <= now and t % STEP == 0}
    if not rows or now - max(rows) > 30 * 60000:
        raise ValueError("Expired intervals")
    return json.dumps(
        {"region": region, "credit": credit, "through": max(rows), "samples": rows},
        allow_nan=False,
        separators=(",", ":"),
    ).encode()


_lock = threading.Lock()
_cache = {}


def get(path):
    region = ROUTES[path]
    with _lock:
        now = time.monotonic()
        expires, body = _cache.get(region, (0, None))
        if now >= expires:
            try:
                body = report(region, int(time.time() * 1000))
            except ERRORS:
                body = None
            _cache[region] = (now + (240 if body else 60), body)
        return body
