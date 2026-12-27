"""Bounded downloads and rolling market history for public adapters."""

import csv
import gzip
import math
import threading
from http.client import HTTPException
from urllib.request import Request, urlopen

HOUR = 3_600_000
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


def download(url, limit, timeout=10):
    req = Request(
        url,
        headers={"Accept-Encoding": "gzip", "User-Agent": "PulsixGrid/1.0 (+https://pulsixai.io)"},
    )
    with urlopen(req, timeout=timeout) as response:
        stream = (
            gzip.GzipFile(fileobj=response)
            if response.headers.get("Content-Encoding") == "gzip"
            else response
        )
        data = stream.read(limit + 1)
        if not data or len(data) > limit:
            raise ValueError("Invalid market response size")
        return data


def number(v):
    if isinstance(v, bool):
        raise TypeError("Boolean MW")
    v = float(v)
    if not math.isfinite(v):
        raise ValueError("Nonfinite reading")
    return v


class History:
    hub_count: int

    def __init__(self):
        self.history = {k: {} for k in ("rt", "da", "fuel", "storage", "demand", "reserves")}
        self.lock = threading.Lock()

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
                or len(self.history["rt"][latest]) != self.hub_count
                or len(self.history["da"][da_end]) != self.hub_count,
            }
        else:
            output["prices"] = {"error": True}
        return output
