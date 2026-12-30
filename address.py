"""One explicit US address lookup. No local history, coordinates or request logs."""

import json
import math
import re
import threading
import time
from collections import deque
from http.client import HTTPException
from urllib.parse import urlencode
from urllib.request import urlopen

_recent = deque()
_lock = threading.Lock()


def lookup(body, headers, origin):
    def result(status, matches=()):
        return status, json.dumps({"matches": matches}, allow_nan=False).encode()

    if (
        headers.get("origin") != origin
        or headers.get("sec-fetch-site") != "same-origin"
        or headers.get("x-grid-view") != "address-v1"
        or headers.get("content-type") != "application/json"
    ):
        return result(403)
    if not isinstance(body, (str, bytes)) or len(body) > 1024:
        return result(400)
    try:
        payload = json.loads(body)
        if not isinstance(payload, dict) or set(payload) != {"address"}:
            return result(400)
        address = payload["address"]
        if not isinstance(address, str) or not re.fullmatch(
            r"[0-9][\w .,'#&/’\-]{6,179}", address.strip()
        ):
            return result(400)
    except (ValueError, RecursionError):
        return result(400)
    with _lock:
        now = time.monotonic()
        while _recent and _recent[0] < now - 60:
            _recent.popleft()
        if len(_recent) >= 30:
            return result(429)
        _recent.append(now)
    query = urlencode(
        {"address": address.strip(), "benchmark": "Public_AR_Current", "format": "json"}
    )
    try:
        with urlopen(
            "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?" + query, timeout=7
        ) as response:
            rows = json.loads(response.read(100_000))["result"]["addressMatches"]
        matches = []
        for row in rows[:5]:
            c = row["coordinates"]
            x, y = float(c["x"]), float(c["y"])
            label, state = row["matchedAddress"], row["addressComponents"]["state"]
            if (
                math.isfinite(x)
                and math.isfinite(y)
                and -180 <= x <= 180
                and 18 <= y <= 72
                and isinstance(label, str)
                and len(label) <= 240
                and re.fullmatch("[A-Z]{2}", state)
            ):
                matches.append({"label": label, "state": state, "xy": [x, y]})
        return result(200, matches)
    except (KeyError, TypeError, ValueError, OverflowError, OSError, HTTPException, RecursionError):
        return result(503)
