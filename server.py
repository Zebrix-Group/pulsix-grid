"""Loopback-only public data service. No filesystem browser or private data endpoints."""

import argparse
import concurrent.futures
import json
import math
import mimetypes
import re
import threading
import time
from datetime import datetime
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen

import address
import direct
import eia
import radar
import readings as interval_reports
import spp
from miso import market
from weather import paths as weather_paths
from weather import weather

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / ".cache"
BASE = "https://www.ercot.com/api/1/services/read/dashboards/"
# Minimum seconds between requests for each display, shared across viewers.
FEEDS = {
    "prices": ("system-wide-prices", 90),
    "demand": ("supply-demand", 90),
    "fuel": ("fuel-mix", 90),
    "storage": ("energy-storage-resources", 90),
    "reserves": ("daily-prc", 30),
}
ZONES = list(json.loads((ROOT / "texas.json").read_bytes())["anchors"])


def number(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise ValueError("Invalid number")
    return v


def epoch(iso):
    instant = datetime.fromisoformat(iso)
    if instant.tzinfo is None:
        raise ValueError("Missing UTC offset")
    return int(instant.timestamp() * 1000)


def points(rows):
    pairs = sorted([[number(t), v] for t, v in rows], key=lambda row: row[0])
    if not pairs:
        raise ValueError("No observations")
    return pairs


def readings(key, d):
    if key == "prices":

        def prices(k):
            return points(
                (
                    r["interval"],
                    {z: number(r["lz" + z]) for z in ZONES if r.get("lz" + z) is not None},
                )
                for r in d[k]
                if any(r.get("lz" + z) is not None for z in ZONES)
            )

        return {"rt": prices("rtSppData"), "da": prices("damSppData")}
    if key == "fuel":
        return points(
            (epoch(t), [number(v["Wind"]["gen"]), number(v["Solar"]["gen"])])
            for day in d["data"].values()
            for t, v in day.items()
        )
    if key == "storage":
        return points((r["epoch"], number(r["netOutput"])) for r in d["currentDay"]["data"])
    if key == "reserves":
        return points((r["epoch"], number(r["prc"])) for r in d["data"])
    return points((r["epoch"], number(r["demand"])) for r in d["data"] if r["forecast"] == 0)


def fetch(key):
    url = BASE + FEEDS[key][0] + ".json"
    req = Request(url, headers={"User-Agent": "PulsixGrid/0.1 (+https://pulsixai.io)"})
    with urlopen(req, timeout=15) as f:
        return json.loads(f.read(8_000_000))


class Cache:
    def __init__(self, path):
        self.path = path
        self.items = {}
        self.lock = threading.Lock()
        self.pending = set()
        self.next = {}
        for key in FEEDS:
            try:
                self.items[key] = json.loads((path / (key + ".json")).read_bytes())
            except (OSError, ValueError):
                pass

    def refresh(self, key, loader=fetch):
        old = self.items.get(key, {})
        try:
            raw = loader(key)
            stamp = epoch(raw["lastUpdated"])
            if stamp < old.get("updated", 0) or stamp > time.time() * 1000 + 300000:
                raise ValueError("Invalid publication time")
            item = {"updated": stamp, "series": readings(key, raw), "error": False}
            tmp = self.path / (key + ".tmp")
            tmp.write_text(json.dumps(item), encoding="utf8")
            tmp.replace(self.path / (key + ".json"))
        except (
            ValueError,
            KeyError,
            IndexError,
            TypeError,
            AttributeError,
            OSError,
            OverflowError,
            HTTPException,
        ) as e:
            print("Feed unavailable", key, type(e).__name__, flush=True)
            item = {**old, "error": True}
        with self.lock:
            self.items[key] = item
            self.pending.discard(key)
            self.next[key] = time.monotonic() + FEEDS[key][1]

    def snapshot(self, pool):
        with self.lock:
            for key in FEEDS:
                if key not in self.pending and time.monotonic() >= self.next.get(key, 0):
                    self.pending.add(key)
                    pool.submit(self.refresh, key)
            return dict(self.items)


def public_path(path):
    if path == "/":
        return ROOT / "dist/index.html"
    if path[1:] in eia.MAPS:
        return CACHE / (path.split("/")[-1] + ".gz")
    if path == "/brand.png":
        return CACHE / "brand.png"
    if re.fullmatch(r"/assets/[A-Za-z0-9_-]+[.](css|js|woff2|svg|png|bin|json)", path):
        return ROOT / "dist" / path[1:]
    return None


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        port = self.server.server_port
        host = self.headers.get("Host")
        if host not in (f"127.0.0.1:{port}", f"localhost:{port}") or self.path != "/api/address":
            return self.send_error(403)
        length = self.headers.get("Content-Length", "")
        if not re.fullmatch("[0-9]{1,4}", length) or int(length) > 1024:
            return self.send_error(400)
        status, body = address.lookup(
            self.rfile.read(int(length)),
            {k.lower(): v for k, v in self.headers.items()},
            "http://" + host,
        )
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        port = self.server.server_port
        if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return self.send_error(403)
        path = self.path.split("?", 1)[0]
        if path[1:].startswith(radar.PREFIX):
            body = radar.get(path[1:])
            if not body:
                return self.send_error(404)
            mime = "application/octet-stream"
        elif path[1:] in weather_paths:
            body = weather.get(weather_paths[path[1:]])
            mime = "application/json"
        elif path[1:] in interval_reports.ROUTES:
            body = interval_reports.get(path[1:])
            if not body:
                return self.send_error(503)
            mime = "application/json"
        elif path[1:] in eia.RESEARCH:
            region = path.split("/")[-1]
            preview = CACHE / f"research-{region}.json"
            if not preview.is_file() or preview.is_symlink():
                return self.send_error(404)
            body = preview.read_bytes()
            mime = "application/json"
        elif path[1:] in direct.ROUTES:
            body = direct.get(path[1:], hosted=False)
            mime = "application/json"
        elif path[1:] in eia.ROUTES:
            body = json.dumps(eia.ROUTES[path[1:]](), allow_nan=False).encode()
            mime = "application/json"
        elif path in ("/api/miso/examples", "/api/spp/examples") or path[1:] in eia.EXAMPLES:
            from demo import example

            body = json.dumps(
                {
                    "version": 1,
                    "sites": example(
                        None,
                        None,
                        midcontinent=path == "/api/miso/examples",
                        southwest=path == "/api/spp/examples",
                        region=eia.EXAMPLES.get(path[1:]),
                    ),
                }
            ).encode()
            mime = "application/json"
        elif path in ("/api/miso", "/api/spp"):
            provider = spp.market if path == "/api/spp" else market
            body = json.dumps(provider.snapshot(), allow_nan=False).encode()
            mime = "application/json"
        elif path == "/api/ercot":
            body = json.dumps(
                self.server.cache.snapshot(self.server.pool), allow_nan=False
            ).encode()
            mime = "application/json"
        elif path == "/api/relationships" and hasattr(self.server, "relationships"):
            if (
                self.headers.get("X-Grid-View") != "relationships-v1"
                or self.headers.get("Origin") not in (None, "http://" + self.headers["Host"])
                or self.headers.get("Sec-Fetch-Site") != "same-origin"
            ):
                return self.send_error(403)
            body = self.server.relationships
            mime = "application/json"
        elif path == "/api/config":
            body = json.dumps(
                {
                    **({"relationships": True} if hasattr(self.server, "relationships") else {}),
                    "badge": (CACHE / "brand.png").is_file(),
                    "meters": getattr(self.server, "site_count", 0),
                }
            ).encode()
            mime = "application/json"
        elif path == "/api/meters" and hasattr(self.server, "meter_view"):
            if (
                self.headers.get("Sec-Fetch-Site") != "same-origin"
                or self.headers.get("X-Grid-View") != "meter-v1"
                or self.headers.get("Origin") not in (None, "http://" + self.headers["Host"])
            ):
                return self.send_error(403)
            try:
                sites = self.server.meter_view(self.client_address, port)
                body = json.dumps({"version": 1, "sites": sites}, allow_nan=False).encode()
            except (OSError, ValueError, TypeError, RuntimeError):
                return self.send_error(503)
            mime = "application/json"
        else:
            file = public_path(path)
            if not file or not file.is_file() or file.is_symlink():
                return self.send_error(404)
            body = file.read_bytes()
            mime = mimetypes.guess_type(file)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        if path[1:] in eia.MAPS:
            self.send_header("Content-Encoding", "gzip")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; connect-src 'self'; worker-src 'self' blob:; font-src 'self' data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
        )
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store" if path.startswith("/api/") else "no-cache")
        self.end_headers()
        self.wfile.write(body)


def serve(port=4178, meter_view=None, site_count=0, *, relationships=None):
    CACHE.mkdir(exist_ok=True)
    with (
        ThreadingHTTPServer(("127.0.0.1", port), Handler) as http,
        concurrent.futures.ThreadPoolExecutor(5) as pool,
    ):
        if relationships is not None:
            from graph_export import encode

            http.relationships = encode(json.loads(Path(relationships).read_bytes()))
        if meter_view:
            http.meter_view = meter_view
            http.site_count = site_count
        http.cache = Cache(CACHE)
        http.pool = pool
        http.cache.snapshot(pool)
        print(f"Pulsix Grid http://127.0.0.1:{port}", flush=True)
        http.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4178)
    parser.add_argument("--demo", action="store_true", help="Show synthetic meter fixtures")
    parser.add_argument("--relationships", type=Path, help="Validated local Neo4j export")
    args = parser.parse_args()
    if args.demo:
        from demo import example

        serve(args.port, example, 3, relationships=args.relationships)
    else:
        serve(args.port, relationships=args.relationships)
