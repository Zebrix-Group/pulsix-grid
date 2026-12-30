"""Public HTTP API adapter for a read-only deployment. Includes no customer provider."""

import base64
import gzip
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import address
import direct
import eia
import radar
import readings
import spp
from miso import market
from server import ROOT, Cache
from weather import paths as weather_paths
from weather import weather

cache = Cache(Path("/tmp"))
GRID_ORIGIN = "https://pulsixgrid.ai"
ORIGINS = {"pulsixgrid.ai": GRID_ORIGIN, "pulsixenergy.ai": "https://pulsixenergy.ai"}
ALIASES = {"www.pulsixgrid.ai", "pulsixgrid.com", "www.pulsixgrid.com"}
# Search engines and assistants read these at the root of the Grid domain only.
# The last two entries prove to Google and to IndexNow (Bing and others) that the domain is ours.
# Both are public by design. Keep them.
GOOGLE = "google7b3944e2b0897b6a.html"
INDEXNOW = "e77e47c22c16d9fddbad1a73b823ca65"
SITE_FILES = {
    "/robots.txt": f"User-agent: *\nAllow: /\n\nSitemap: {GRID_ORIGIN}/sitemap.xml\n",
    "/sitemap.xml": (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"<url><loc>{GRID_ORIGIN}/</loc></url></urlset>\n"
    ),
    "/llms.txt": f"""# Pulsix Grid

> Pulsix Grid is an open-source, interactive map of the U.S. power grid from Pulsix AI. It shows transmission lines, substations and power plants, with hourly electricity demand for the Lower 48 states and seven grid operators: ERCOT, MISO, SPP, PJM, CAISO, NYISO and ISO-NE. Alaska and Hawaii have maps without hourly demand.

It does not show the power on a line, an outage, or which substation serves a building. Map data © OpenStreetMap contributors. Not affiliated with or endorsed by EIA, ERCOT or any other grid operator named here.

## Maps

- [National]({GRID_ORIGIN}/?region=national)
- [ERCOT]({GRID_ORIGIN}/?region=texas)
- [MISO]({GRID_ORIGIN}/?region=miso)
- [SPP]({GRID_ORIGIN}/?region=spp)
- [PJM]({GRID_ORIGIN}/?region=pjm)
- [CAISO]({GRID_ORIGIN}/?region=caiso)
- [NYISO]({GRID_ORIGIN}/?region=nyiso)
- [ISO-NE]({GRID_ORIGIN}/?region=isone)
- [Alaska]({GRID_ORIGIN}/?region=alaska)
- [Hawaii]({GRID_ORIGIN}/?region=hawaii)

## About

- [About Pulsix Grid](https://pulsixenergy.ai/pulsix-grid): What it shows, where the data comes from and what it leaves out.
- [Source code](https://github.com/Zebrix-Group/pulsix-grid): MIT License.
""",
    f"/{GOOGLE}": f"google-site-verification: {GOOGLE}",
    f"/{INDEXNOW}.txt": INDEXNOW,
}
POLICY = (
    "default-src 'self'; connect-src 'self'; worker-src 'self' blob:; "
    "font-src 'self' data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
    "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
)
TYPES = {
    "bin": "application/octet-stream",
    "js": "text/javascript",
    "json": "application/json",
    "woff2": "font/woff2",
    "css": "text/css",
    "png": "image/png",
    "svg": "image/svg+xml",
    "txt": "text/plain; charset=utf-8",
    "xml": "application/xml",
    "html": "text/html",
}


def observe():
    # Wait for all due sources before Lambda freezes this execution environment.
    with ThreadPoolExecutor(5) as pool:
        cache.snapshot(pool)
    return json.dumps(cache.items, allow_nan=False, separators=(",", ":")).encode()


def allowed(path):
    return (
        path in eia.MAPS
        or path in {f"{k}-examples.json" for k in eia.HOURLY}
        or path
        in {
            "index.html",
            "notices.txt",
            "examples.json",
            "miso-examples.json",
            "spp-examples.json",
        }
        or bool(
            re.fullmatch(
                r"assets/[a-zA-Z0-9_-]+\.(?:js|css|woff2|png|svg|bin|json)|data/(?:osm|roads)-[0-9a-f]{12}\.json",
                path,
            )
        )
    )


def handler(event, _context):
    method = event["requestContext"]["http"]["method"]
    path = event["rawPath"].removeprefix("/").removeprefix("grid/map/") or "index.html"
    if path == "grid/map":
        path = "index.html"
    headers = {
        "content-security-policy": POLICY,
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "cache-control": "no-store",
        "vary": "Accept-Encoding",
    }

    # A cross-origin parent is allowed only on the dedicated Grid embed.
    domain = event["requestContext"].get("domainName", "").lower()
    params = event.get("queryStringParameters") or {}
    if path == "index.html" and params.get("embed") == "1":
        parents = "'self'"
        if domain == "pulsixgrid.ai":
            parents += " https://pulsixenergy.ai"
        headers["content-security-policy"] = POLICY.replace(
            "frame-ancestors 'none'", f"frame-ancestors {parents}"
        )

    def empty(status):
        return {"statusCode": status, "headers": headers, "body": ""}

    # Use the gateway's domain, never a client-provided forwarding header.
    if domain in ALIASES:
        if method not in {"GET", "HEAD"}:
            return empty(405)
        target = event["rawPath"]
        query = event.get("rawQueryString", "")
        if not target.startswith("/") or re.search(r"[\x00-\x20\x7f]", target + query):
            return empty(400)
        headers["location"] = GRID_ORIGIN + target + ("?" + query if query else "")
        return empty(308)

    if path == "api/address" and method == "POST":
        if domain not in ORIGINS:
            return empty(403)
        if event.get("isBase64Encoded") or params:
            return empty(400)
        status, body = address.lookup(
            event.get("body"), event.get("headers") or {}, ORIGINS[domain]
        )
        headers["content-type"] = "application/json"
        return {
            "statusCode": status,
            "headers": headers,
            "body": body.decode(),
            "isBase64Encoded": False,
        }
    if method not in {"GET", "HEAD"}:
        return empty(405)
    encoded = False
    if domain == "pulsixgrid.ai" and event["rawPath"] in SITE_FILES:
        body = SITE_FILES[event["rawPath"]].encode()
        ext = path.rsplit(".", 1)[-1]
        headers["cache-control"] = "public,max-age=3600"
    elif path.startswith(radar.PREFIX):
        body = radar.get(path)
        if not body:
            return empty(404)
        ext = "bin"
        headers["cache-control"] = "public,max-age=3600,immutable"
    elif path in weather_paths:
        body = weather.get(weather_paths[path])
        ext = "json"
        headers["cache-control"] = "public,max-age=30"
    elif path in readings.ROUTES:
        body = readings.get(path)
        if not body:
            return empty(503)
        ext = "json"
        headers["cache-control"] = "public,max-age=60"
    elif path in eia.RESEARCH:
        region = path.split("/")[-1]
        if not os.environ.get("GRID_RESEARCH_BUCKET"):
            return empty(404)
        import boto3
        from botocore.exceptions import BotoCoreError, ClientError

        try:
            snapshot = boto3.client("s3").get_object(
                Bucket=os.environ["GRID_RESEARCH_BUCKET"], Key=f"public/{region}.json"
            )
            body = snapshot["Body"].read(1600001)
            doc = json.loads(body)
            if (
                len(body) > 1600000
                or doc.get("market") != eia.RESEARCH[path]
                or doc.get("version") != region + "-v1"
            ):
                return empty(503)
        except (BotoCoreError, ClientError, OSError, ValueError, AttributeError):
            return empty(503)
        ext = "json"
        headers["cache-control"] = "public,max-age=60"
    elif path in direct.ROUTES:
        body = direct.get(path, hosted=True)
        ext = "json"
        headers["cache-control"] = "public,max-age=180"
    elif path in eia.ROUTES:
        report = eia.ROUTES[path]()
        body = json.dumps(report, allow_nan=False).encode()
        ext = "json"
        # Keep a failed report briefly so the next request can recover.
        headers["cache-control"] = f"public,max-age={5 if report.get('error') else 600}"
    elif path == "api/config":
        body = b'{"meters":0,"badge":false}'
        ext = "json"
    elif path in ("api/miso", "api/spp"):
        provider = spp.market if path == "api/spp" else market
        body = json.dumps(provider.snapshot(), allow_nan=False).encode()
        ext = "json"
        headers["cache-control"] = "public,max-age=60"
    elif path == "api/ercot":
        body = observe()
        ext = "json"
        headers["cache-control"] = "public,max-age=25"
    else:
        if path in eia.EXAMPLES:
            path = eia.EXAMPLES[path] + "-examples.json"
        if path == "api/spp/examples":
            path = "spp-examples.json"
        if path == "api/miso/examples":
            path = "miso-examples.json"
        if path == "api/examples":
            path = "examples.json"
        if not allowed(path):
            return empty(404)
        file = ROOT / "dist" / path
        if path.startswith("data/"):
            file = Path(str(file) + ".gz")
            encoded = True
        if not file.is_file() or file.is_symlink():
            return empty(404)
        body = file.read_bytes()
        ext = path.rsplit(".", 1)[-1]
        # These keep a fixed name when their contents change.
        immutable = path.startswith(("assets/", "data/osm-")) and not re.fullmatch(
            r"assets/(relief(-[a-z]+)?\.png|elevation-[a-z]+\.png|scene-[a-z]+\.json)", path
        )
        headers["cache-control"] = (
            "public,max-age=31536000,immutable" if immutable else "public,max-age=120"
        )
    headers["content-type"] = TYPES[ext]
    if encoded or (
        len(body) > 1024
        and ext in {"html", "json", "txt", "xml", "js", "css", "svg"}
        and "gzip" in event.get("headers", {}).get("accept-encoding", "")
    ):
        if not encoded:
            body = gzip.compress(body, compresslevel=4)
        headers["content-encoding"] = "gzip"
    return {
        "statusCode": 200,
        "headers": headers,
        "isBase64Encoded": True,
        "body": base64.b64encode(body).decode() if method == "GET" else "",
    }
