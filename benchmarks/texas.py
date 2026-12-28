"""Prepare fixed 2026 historical slices for the offline Chronos benchmark."""

import calendar
import hashlib
import io
import json
import math
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

CACHE = Path(".cache")
MONTHS = ("Jan", "Apr", "Jul", "Oct")
ZONE = ZoneInfo("America/Chicago")
STEP = timedelta(minutes=15)
PRICE = {"LZ_NORTH": "north", "LZ_WEST": "west"}
FILES = ("c2west.txt", "c2solar.xlsx", "c2price.zip")


def ends(month):
    """Interval ends within one delivery month. Skip DST transition months."""
    m = list(calendar.month_abbr).index(month)
    start = datetime(2026, m, 1, tzinfo=ZONE)
    n = calendar.monthrange(2026, m)[1] * 96
    stop = start + STEP * n
    if stop.utcoffset() != start.utcoffset():
        raise ValueError("Select a month without a clock change")
    return [start + STEP * i for i in range(1, n + 1)]


def weather(lines):
    readings = {}
    for line in lines:
        row = line.split()
        if len(row) != 23:
            raise ValueError("Unexpected USCRN row")
        t = datetime.strptime(row[1] + row[2], "%Y%m%d%H%M").replace(tzinfo=UTC)
        temp, ghi = float(row[8]), float(row[10])
        if t in readings:
            raise ValueError("Duplicate time")
        readings[t] = (
            temp if -80 <= temp <= 65 else None,
            ghi if 0 <= ghi <= 2000 and row[11] == "0" else None,
        )
    return readings


def average(readings, end, col):
    values = [readings.get(end - timedelta(minutes=m), (None, None))[col] for m in (10, 5, 0)]
    return sum(values) / 3 if None not in values else None


def add(d, t, v):
    if t in d or not isinstance(v, (float, int)) or not math.isfinite(v):
        raise ValueError("Duplicate or invalid interval")
    d[t] = v


def generation(rows):
    header = next(rows)
    expected = [f"{(i // 4) % 24}:{(i % 4) * 15:02d}" for i in range(1, 97)]
    if list(header[4:]) != expected:
        raise ValueError("Unexpected fuel time labels")
    result = {}
    for date, fuel, _, total, *values in rows:
        if fuel != "Solar":
            continue
        if abs(sum(values) - total) > 0.01:
            raise ValueError("Solar daily energy mismatch")
        for k, v in enumerate(values, 1):
            add(result, date.replace(tzinfo=ZONE) + STEP * k, 4 * v)
    return result


def prices(rows):
    if next(rows)[-1] != "Settlement Point Price":
        raise ValueError("Unexpected price columns")
    result = {name: {} for name in PRICE.values()}
    for date, h, q, repeat, zone, kind, price in rows:
        if kind != "LZ" or zone not in PRICE:
            continue
        if repeat != "N" or not (1 <= h <= 24 and 1 <= q <= 4):
            raise ValueError("Unexpected interval")
        t = datetime.strptime(date, "%m/%d/%Y").replace(tzinfo=ZONE) + STEP * ((h - 1) * 4 + q)
        add(result[PRICE[zone]], t, price)
    return result


def prepare():
    import openpyxl

    metadata = {k: hashlib.sha256((CACHE / k).read_bytes()).hexdigest() for k in FILES}
    with (CACHE / FILES[0]).open() as f:
        wx = weather(f)
    fuel = openpyxl.load_workbook(CACHE / FILES[1], read_only=True, data_only=True)
    with zipfile.ZipFile(CACHE / FILES[2]) as z:
        (name,) = z.infolist()
        if not name.filename.endswith("RTMLZHBSPP_2026.xlsx") or name.file_size > 50000000:
            raise ValueError("Unexpected price workbook")
        price = openpyxl.load_workbook(io.BytesIO(z.read(name)), read_only=True, data_only=True)
    data = {}
    for month in MONTHS:
        times = ends(month)
        series = {"solar": generation(fuel[month].values), **prices(price[month].values)}
        if any(set(v) != set(times) for v in series.values()):
            raise ValueError(f"Incomplete market month {month}")
        data[month] = {k: [v[t] for t in times] for k, v in series.items()}
        for i, k in enumerate(("temperature", "irradiance")):
            data[month][k] = [average(wx, t, i) for t in times]
        print(month, len(times), {k: v.count(None) for k, v in data[month].items()}, flush=True)
    fuel.close()
    price.close()
    return {"sha256": metadata, "months": data}


if __name__ == "__main__":
    (CACHE / "chronos-input.json").write_text(json.dumps(prepare(), allow_nan=False))
