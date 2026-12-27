"""Public MISO displays. Market EST is fixed at UTC-5, including in summer."""

import csv
import gzip
import json
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.request import Request, urlopen

EST = timezone(timedelta(hours=-5))
HOUR = 3_600_000
API = "https://public-api.misoenergy.org/api/"
PROFILE = json.loads(Path(__file__).with_name("miso.json").read_bytes())
HUBS = {
    {"Minnesota": "MINN", "Mississippi": "MS"}.get(k, k.upper()) + ".HUB": k
    for k in PROFILE["anchors"]
}
ERRORS = (
    ValueError,
    TypeError,
    AttributeError,
    KeyError,
    IndexError,
    OverflowError,
    HTTPException,
    EOFError,
    OSError,
    csv.Error,
)
CURRENT = "MarketPricing/GetLmpConsolidatedTable"
ROLLING = "MarketPricing/GetRealTimeFiveMinExPost/Rolling"
RESERVE = "CsatRealTimeReserveMargin"
RENEW = "WindSolar/GetCombined"


def download(url, limit):
    req = Request(
        url,
        headers={"Accept-Encoding": "gzip", "User-Agent": "PulsixGrid/1.0 (+https://pulsixai.io)"},
    )
    with urlopen(req, timeout=10) as response:
        stream = (
            gzip.GzipFile(fileobj=response)
            if response.headers.get("Content-Encoding") == "gzip"
            else response
        )
        data = stream.read(limit + 1)
        if not data or len(data) > limit:
            raise ValueError("Invalid MISO response size")
        return data


def number(v):
    if isinstance(v, bool):
        raise TypeError("Boolean MW")
    v = float(v)
    if not math.isfinite(v):
        raise ValueError("Nonfinite reading")
    return v


def est(value, fmt=None):
    dt = datetime.strptime(value, fmt) if fmt else datetime.fromisoformat(value)
    if dt.tzinfo is not None:
        raise ValueError("Expected unzoned EST")
    return int(dt.replace(tzinfo=EST).timestamp() * 1000)


def ref(doc):
    return est(doc["RefId"], "%d-%b-%Y - Interval %H:%M EST")


def demand(doc):
    info = doc["LoadInfo"]
    day = info["RefId"].split(" ")[0]
    latest = ref(info)
    rows = {}
    for item in info["FiveMinTotalLoad"]:
        row = item["Load"]
        stamp = est(day + " " + row["Time"], "%d-%b-%Y %H:%M")
        if stamp <= latest and row.get("Value") is not None:
            rows[stamp] = number(row["Value"])
    return rows


def generation(doc):
    by_time = {}
    for row in doc["Fuel"]["Type"]:
        if row["CATEGORY"] in ("Wind", "Solar", "Battery Storage") and row.get("ACT") is not None:
            t = est(row["INTERVALEST"], "%Y-%m-%d %I:%M:%S %p")
            by_time.setdefault(t, {})[row["CATEGORY"]] = number(row["ACT"])
    fuel = {t: [v["Wind"], v["Solar"]] for t, v in by_time.items() if "Wind" in v and "Solar" in v}
    storage = {t: v["Battery Storage"] for t, v in by_time.items() if "Battery Storage" in v}
    return fuel, storage


def system(rows, field):
    return {
        est(r["intervalEndEst"]): number(r[field])
        for r in rows
        if r["region"] == "System" and r.get(field) is not None
    }


def forecast(key):
    # The display has interval times but no issue timestamp. Report retrieval separately.
    checked, doc = source(RESERVE if key == "demand" else RENEW)
    if key == "demand":
        return checked, system(doc, "loadForecast")
    rows = {}
    for r in doc["instance"]:
        if not r.get("ForecastDateTimeEST"):
            continue
        start = est(r["ForecastDateTimeEST"], "%Y-%m-%d %I:%M:%S %p")
        if datetime.fromtimestamp(start / 1000, EST).hour + 1 != int(r["ForecastHourEndingEST"]):
            raise ValueError("Invalid renewable hour")
        rows[start + HOUR] = tuple(
            number(r[k]) if r.get(k) is not None else None
            for k in ("ForecastWindValue", "ForecastSolarValue")
        )
    return checked, rows


def hubs(group):
    return {
        HUBS[r["name"]]: number(r["LMP"])
        for r in group["PricingNode"]
        if r["name"] in HUBS and r.get("LMP") is not None
    }


def current(doc):
    data = doc["LMPData"]
    t = ref(data)
    day = data["RefId"].split(" ")[0]
    da = data["DayAheadExPostLMP"]
    end = est(day, "%d-%b-%Y") + int(da["HourAndMin"].removeprefix("HE ")) * HOUR
    return {t: hubs(data["FiveMinLMP"])}, {end: hubs(da)}


def day_ahead(raw):
    lines = raw.decode("utf-8-sig").splitlines()
    start = est(lines[1].strip(), "%m/%d/%Y")
    reader = csv.reader(lines[4:])
    if next(reader, [])[3:] != [f"HE {i}" for i in range(1, 25)]:
        raise ValueError("Unknown day-ahead layout")
    rows = {}
    for r in reader:
        if len(r) == 27 and r[0] in HUBS and r[2] == "LMP":
            for i, value in enumerate(r[3:], 1):
                if value:
                    rows.setdefault(start + i * HOUR, {})[HUBS[r[0]]] = number(value)
    return rows


def rolling(raw):
    # A full operating day can contain nearly a million rows. Decode only the
    # flat hub arrays, never materialize every commercial pricing node in memory.
    if not raw.startswith(
        b'{"headers":["INTERVAL","CPNODE","LMP","MLC","MCC"],"data":['
    ) or not raw.rstrip().endswith(b"]}"):
        raise ValueError("Unknown rolling LMP layout")
    rows = {}
    for match in re.finditer(rb'\["[0-9:T-]+","[A-Z]+\.HUB",[^\[\]]{1,150}\]', raw):
        interval, node, lmp, _, _ = json.loads(match.group())
        if node in HUBS and lmp is not None:
            rows.setdefault(est(interval), {})[HUBS[node]] = number(lmp)
    if not rows:
        raise ValueError("No hub intervals")
    return rows


def fetch(key):
    if key == "day":
        date = datetime.now(EST).strftime("%Y%m%d")
        return day_ahead(
            download(
                f"https://docs.misoenergy.org/marketreports/{date}_da_expost_lmp.csv", 5_000_000
            )
        )
    if key == ROLLING:
        return rolling(download(API + key, 80_000_000))
    return json.loads(download(API + key, 3_000_000))


# Share requests between weather, market and simultaneous viewers in this process.
TTL = {
    CURRENT: 90,
    "RealTimeTotalLoad": 90,
    "FuelMix/Today": 90,
    RESERVE: 180,
    RENEW: 900,
    ROLLING: 1800,
    "day": 3600,
}
locks = {key: threading.Lock() for key in TTL}
cache = {}
retry = {}


def source(key):
    with locks[key]:
        if time.monotonic() >= retry.get(key, 0):
            retry[key] = time.monotonic() + 120
            cache.pop(key, None)
            cache[key] = (int(time.time() * 1000), fetch(key))
            retry[key] = time.monotonic() + TTL[key]
        if key not in cache:
            raise ValueError("Waiting to retry MISO")
        return cache[key]


def read(key):
    try:
        doc = source(key)[1]
        if key == CURRENT:
            rt, da = current(doc)
            return {"rt": rt, "da": da}
        if key == "FuelMix/Today":
            fuel, storage = generation(doc)
            return {"fuel": fuel, "storage": storage}
        if key == RESERVE:
            return {"reserves": system(doc, "reserveMargin")}
        if key == "RealTimeTotalLoad":
            return {"demand": demand(doc)}
        return {"rt" if key == ROLLING else "da": doc}
    except ERRORS:
        return {}


class Market:
    def __init__(self):
        self.history = {k: {} for k in ("rt", "da", "fuel", "storage", "demand", "reserves")}
        self.lock = threading.Lock()

    def snapshot(self):
        with self.lock:
            with ThreadPoolExecutor(6) as pool:
                results = list(
                    pool.map(
                        read,
                        [ROLLING, "day", CURRENT, "RealTimeTotalLoad", "FuelMix/Today", RESERVE],
                    )
                )
            return self.merge(results, int(time.time() * 1000))

    def merge(self, results, now):
        received = set()
        for result in results:
            for key, rows in result.items():
                for t, value in rows.items():
                    if now - 24 * HOUR < t <= now + (HOUR if key == "da" else 0) and value != {}:
                        received.add(key)
                        self.history[key][t] = value
        output = {}
        for key, rows in self.history.items():
            self.history[key] = {t: v for t, v in rows.items() if t > now - 24 * HOUR}
            pairs = sorted(self.history[key].items())
            output[key] = {
                "updated": pairs[-1][0] if pairs else 0,
                "series": pairs,
                "error": key not in received,
            }
        rt, da = output.pop("rt"), output.pop("da")
        latest = rt["updated"]
        da_end = ((latest + HOUR - 1) // HOUR) * HOUR
        if latest:
            output["prices"] = {
                "updated": latest,
                "series": {"rt": rt["series"], "da": da["series"]},
                "error": rt["error"]
                or da_end not in self.history["da"]
                or len(self.history["rt"][latest]) != len(HUBS)
                or len(self.history["da"][da_end]) != len(HUBS),
            }
        else:
            output["prices"] = {"error": True}
        return output


market = Market()
