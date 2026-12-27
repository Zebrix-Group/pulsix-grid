"""On-demand public observations. Fixed providers only, no browser-supplied locations."""

import json
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from hashlib import sha256
from http.client import HTTPException
from urllib.request import Request, urlopen

import eia
import miso
import spp
from forecast import outlook

AIRPORTS = [
    "KAMA",
    "KLBB",
    "KMAF",
    "KELP",
    "KABI",
    "KSJT",
    "KDRT",
    "KDFW",
    "KDAL",
    "KACT",
    "KAUS",
    "KSAT",
    "KLRD",
    "KMFE",
    "KBRO",
    "KCRP",
    "KIAH",
    "KHOU",
    "KBPT",
    "KCLL",
    "KTYR",
    "KGGG",
    "KSPS",
    "KVCT",
    "KCOT",
    "KTPL",
    "KINK",
]
SOLAR = (
    "Austin_33_NW",
    "Bronte_11_NNE",
    "Edinburg_17_NNE",
    "Monahans_6_ENE",
    "Muleshoe_19_S",
    "Palestine_6_WNW",
    "Panther_Junction_2_N",
    "Port_Aransas_32_NNE",
)
AGENT = "PulsixGrid/1.0 (https://github.com/Zebrix-Group/pulsix-grid)"
ERRORS = (
    ValueError,
    KeyError,
    TypeError,
    OSError,
    HTTPException,
    AttributeError,
    OverflowError,
    IndexError,
)
STORM = re.compile(
    r"storm|tornado|hurricane|flood|tropical|wind|squall|lightning|blizzard|hail|typhoon|snow|dust|rain|ice|winter weather",
    re.IGNORECASE,
)


def read(url, tail=False):
    headers = {"User-Agent": AGENT}
    limit = 48000 if tail else 3_000_000
    if tail:
        headers["Range"] = f"bytes=-{limit}"
    with urlopen(Request(url, headers=headers), timeout=5) as response:
        data = response.read(limit + 1)
        if len(data) > limit or not data:
            raise ValueError("Missing or oversized weather data")
        return data


def valid(x, lo, hi):
    return type(x) in (float, int) and math.isfinite(x) and lo <= x <= hi


def reports(rows, now, airports=AIRPORTS, bounds=((-107, 25), (-93, 37))):
    (west, south), (east, north) = bounds
    stations = {}
    for row in rows:
        code = row.get("icaoId")
        lon, lat = row.get("lon"), row.get("lat")
        stamp = row.get("obsTime")
        if (
            code not in airports
            or not valid(lon, west, east)
            or not valid(lat, south, north)
            or not valid(stamp, now - 27 * 3600, now)
        ):
            continue
        temp, wind = row.get("temp"), row.get("wspd")
        temp = round(temp * 1.8 + 32, 1) if valid(temp, -80, 65) else None
        wind = round(wind * 1.150779448, 1) if valid(wind, 0, 250) else None
        if temp is None and wind is None:
            continue
        site = stations.setdefault(
            code,
            {
                "id": code.lower(),
                "name": (code + " · " + str(row.get("name") or "").split(",")[0])[:80].rstrip(" ·"),
                "coordinates": [lon, lat],
                "rows": {},
            },
        )
        site["rows"][stamp] = [int(stamp * 1000), temp, wind]
    for station in stations.values():
        station["rows"] = sorted(station["rows"].values())
    return list(stations.values())


def solar_rows(data, site, now, bounds=((-107, 25), (-93, 37))):
    (west, south), (east, north) = bounds
    rows = []
    for line in data.splitlines():
        fields = line.split()
        if len(fields) != 23 or fields[11] != b"0":
            continue
        try:
            stamp = (
                datetime.strptime((fields[1] + fields[2]).decode("ascii"), "%Y%m%d%H%M")
                .replace(tzinfo=UTC)
                .timestamp()
            )
            lon, lat, value = map(float, (fields[6], fields[7], fields[10]))
        except ValueError:
            continue
        if (
            now - 32 * 3600 <= stamp <= now
            and valid(value, 0, 2000)
            and valid(lon, west, east)
            and valid(lat, south, north)
        ):
            rows.append([int(stamp * 1000), value])
            coordinates = [lon, lat]
    if not rows:
        raise ValueError("No usable solar observations")
    return {
        "id": site.lower().replace("_", "-"),
        "name": site.replace("_", " "),
        "coordinates": coordinates,
        "rows": sorted(rows),
    }


def observations(kind, now, profile=None):
    airports = profile["airports"] if profile else AIRPORTS
    sensors = profile["solar"] if profile else SOLAR
    bounds = profile["bounds"] if profile else ((-107, 25), (-93, 37))

    def batch(ids, index):
        # Space the METAR requests while bounding the overall wait.
        time.sleep(index * 1.55)
        url = (
            "https://aviationweather.gov/api/data/metar?ids="
            + ",".join(ids)
            + "&format=json&hours=26"
        )
        return reports(json.loads(read(url)), now, airports, bounds)

    def radiation(site):
        year = datetime.fromtimestamp(now, UTC).year

        def url(y):
            station = site if profile else "TX_" + site
            return f"https://www.ncei.noaa.gov/pub/data/uscrn/products/subhourly01/{y}/CRNS0101-05-{y}-{station}.txt"

        data = []
        for y in {year, datetime.fromtimestamp(now - 32 * 3600, UTC).year}:
            try:
                data.append(read(url(y), tail=True))
            except ERRORS:
                continue
        return [solar_rows(b"\n".join(data), site, now, bounds)]

    solar = kind == "solar"
    groups = sensors if solar else [airports[i : i + 9] for i in range(0, len(airports), 9)]
    stations = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        tasks = [
            pool.submit(radiation, group) if solar else pool.submit(batch, group, i)
            for i, group in enumerate(groups)
        ]
        for task in tasks:
            try:
                stations.extend(task.result())
            except ERRORS:
                continue
    if not stations:
        raise ValueError("No weather stations")
    return {"stations": stations, "expected": len(sensors if solar else airports)}


def instant(value):
    t = datetime.fromisoformat(value)
    if t.tzinfo is None:
        raise ValueError("Missing time zone")
    return int(t.timestamp() * 1000)


def alerts(doc, now):
    if doc.get("type") != "FeatureCollection" or not isinstance(doc["features"], list):
        raise ValueError("Invalid alert collection")
    events = []
    for item in doc["features"]:
        p = item["properties"]
        if (
            p["status"] != "Actual"
            or p.get("messageType") == "Cancel"
            or not STORM.search(p["event"])
        ):
            continue
        end = min(instant(p["expires"]), instant(p.get("ends") or p["expires"]))
        if not instant(p["effective"]) <= now * 1000 < end:
            continue
        geom = item.get("geometry") or {}
        rings = geom.get("coordinates") or []
        if not isinstance(rings, list):
            rings = []
        polygons = {"Polygon": [rings], "MultiPolygon": rings}.get(geom.get("type"), [])
        events.append(
            {
                "id": "nws-" + sha256(p["id"].encode()).hexdigest()[:20],
                "event": p["event"][:100],
                "area": p["areaDesc"][:400],
                "severity": p["severity"],
                "sent": instant(p["sent"]),
                "expires": end,
                "polygons": polygons,
            }
        )
    return {"alerts": events, "updated": instant(doc["updated"])}


def load(kind, now):
    region, _, kind = kind.rpartition("/")
    adapter = REGIONS.get(region)
    profile = adapter.PROFILE if adapter else None
    if kind == "forecast":
        return outlook(now, read, ERRORS, adapter)
    if kind == "storms":
        area = ",".join(profile["states"]) if profile else "TX"
        return alerts(json.loads(read("https://api.weather.gov/alerts/active?area=" + area)), now)
    return observations(kind, now, profile)


TTL = {"forecast": 900, "stations": 300, "solar": 1800, "storms": 120}
REGIONS = {"miso": miso, "spp": spp, **eia.ADAPTERS}
TTL.update({region + "/" + key: ttl for region in REGIONS for key, ttl in TTL.items()})
paths = {"api/weather/" + k: k for k in TTL}


class Weather:
    def __init__(self):
        self.locks = {k: threading.Lock() for k in TTL}
        self.cache = {}
        self.next = {}

    def get(self, kind):
        with self.locks[kind]:
            now = time.time()
            if now >= self.next.get(kind, 0):
                try:
                    result = load(kind, now)
                    item = {"checked": int(now * 1000), "error": False, **result}
                    json.dumps(item, allow_nan=False)
                    self.next[kind] = now + TTL[kind]
                except ERRORS:
                    # A failed request cannot confirm that a warning still applies.
                    old = (
                        {}
                        if kind.split("/")[-1] in {"storms", "forecast"}
                        else self.cache.get(kind, {})
                    )
                    item = {**old, "error": True}
                    self.next[kind] = now + 120
                self.cache[kind] = item
            return json.dumps(self.cache[kind], allow_nan=False, separators=(",", ":")).encode()


weather = Weather()
