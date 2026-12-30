"""Assemble a public-only zip after npm run build:hosted. Exclude local state and providers."""

import gzip
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import eia
from demo import example
from hosted import allowed


def chunks(data, region="texas"):
    # Keep each API response below the synchronous Lambda payload limit after base64.
    lines = data["layers"].pop("lines")
    stations = data["layers"].pop("stations")
    data["chunks"] = []
    result = {}

    def encode(d):
        return gzip.compress(
            json.dumps(d, separators=(",", ":"), allow_nan=False).encode(), compresslevel=6, mtime=0
        )

    for i in range(0, max(len(lines), len(stations)), 12000):
        body = encode(
            {
                "credit": "© OpenStreetMap contributors, https://opendatacommons.org/licenses/odbl/1-0/",
                "lines": lines[i : i + 12000],
                "stations": stations[i : i + 12000],
            }
        )
        name = "osm-" + hashlib.sha256(body).hexdigest()[:12] + ".json"
        data["chunks"].append(name)
        result[name] = body
    if region != "texas":
        roads = data["layers"].pop("roads")
        data["roadChunks"] = []
        for i in range(0, len(roads), 10000):
            body = encode(roads[i : i + 10000])
            name = "roads-" + hashlib.sha256(body).hexdigest()[:12] + ".json"
            data["roadChunks"].append(name)
            result[name] = body
    result[region + ".json"] = encode(data)
    if max(map(len, result.values())) > 4_200_000:
        raise ValueError("Reduce layer chunk size")
    return result


def notices():
    out = [
        Path("LICENSE").read_text(),
        "OpenStreetMap contributors · ODbL 1.0 https://opendatacommons.org/licenses/odbl/1-0/",
        "Source: ERCOT public data. Terms of Use https://www.ercot.com/help/terms",
        "US EIA Hourly Electric Grid Monitor https://www.eia.gov/electricity/930-content/about.html, US Census Bureau, Natural Earth",
        "AWS Terrain Tiles by Mapzen. USGS 3DEP, SRTM and GMTED2010, NOAA ETOPO1. https://registry.opendata.aws/terrain-tiles/",
        "Overture Maps Foundation, overturemaps.org. Infrastructure and buildings from OpenStreetMap contributors, Microsoft, Google and others · ODbL 1.0",
        "© ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium · CC BY 4.0 https://esa-worldcover.org/en/data-access",
        "CAISO OASIS https://oasis.caiso.com/ · NYISO https://oasis.nyiso.com/ · ISO New England https://www.iso-ne.com/isoexpress/",
        "SPP Marketplace reports https://portal.spp.org/",
        "MISO public data https://www.misoenergy.org/markets-and-operations/rtdataapis/",
        "NOAA/NWS Aviation Weather Center METAR and NWS alerts and grid forecasts. https://www.weather.gov/disclaimer",
        "NOAA NCEI USCRN solar radiation. Diamond et al. (2013). https://www.ncei.noaa.gov/access/crn/products.html",
        "NOAA/NSSL Multi-Radar Multi-Sensor reflectivity. https://registry.opendata.aws/noaa-mrms-pds/",
    ]
    for folder, entry in json.loads(Path("package-lock.json").read_text())["packages"].items():
        if not folder or entry.get("dev"):
            continue
        files = [
            f
            for f in Path(folder).iterdir()
            if f.name.lower().startswith(("license", "copying", "ofl")) and f.is_file()
        ]
        out.append(folder + " " + entry["version"] + " " + entry.get("license", ""))
        out.extend(f.read_text(encoding="utf8") for f in files)
    return "\n\n".join(out)


def build():
    dist = Path("dist")
    if (
        "/grid/map/assets/" not in (dist / "index.html").read_text()
        or not (dist / "assets/relief.png").is_file()
    ):
        raise ValueError("Prepare the public data and run npm run build:hosted first")
    with ZipFile(".cache/public.zip", "w", compression=ZIP_DEFLATED) as z:
        for f in (
            "hosted.py",
            "address.py",
            "server.py",
            "weather.py",
            "radar.py",
            "forecast.py",
            "market_data.py",
            "readings.py",
            "direct.py",
            "market_reports.py",
            "eia.py",
            "markets.json",
            *(name + ".json" for name in (*eia.HOURLY, *eia.STATES)),
            "spp.py",
            "spp.json",
            "miso.py",
            "miso.json",
            "texas.json",
            "LICENSE",
        ):
            z.write(f)
        for f in [dist / "index.html", *(dist / "assets").iterdir()]:
            if not allowed(f.relative_to(dist).as_posix()) or f.is_symlink():
                raise ValueError(f)
            z.write(f)
        z.writestr("dist/examples.json", json.dumps({"version": 1, "sites": example(None, None)}))
        z.writestr(
            "dist/miso-examples.json",
            json.dumps({"version": 1, "sites": example(None, None, midcontinent=True)}),
        )
        z.writestr(
            "dist/spp-examples.json",
            json.dumps({"version": 1, "sites": example(None, None, southwest=True)}),
        )
        z.writestr("dist/notices.txt", notices())
        for region in eia.HOURLY:
            z.writestr(
                f"dist/{region}-examples.json",
                json.dumps({"version": 1, "sites": example(None, None, region=region)}),
            )
        utilities = Path(".cache/utilities.json.gz").read_bytes()
        if len(utilities) > 4_200_000 or json.loads(gzip.decompress(utilities)).get("year") != 2025:
            raise ValueError("Prepare the 2025 utility snapshot")
        z.writestr("dist/data/utilities.json.gz", utilities)
        for name in ("utility-rates", "utility-wires"):
            payload = Path(f".cache/{name}.json.gz").read_bytes()
            if len(payload) > 4_200_000 or not json.loads(gzip.decompress(payload)).get("byId"):
                raise ValueError(f"Check {name}")
            z.writestr(f"dist/data/{name}.json.gz", payload)
        fuels = Path(".cache/plant-fuels.json.gz").read_bytes()
        if len(fuels) > 4_200_000 or not json.loads(gzip.decompress(fuels)).get("plants"):
            raise ValueError("Run plant_fuels.py")
        z.writestr("dist/data/plant-fuels.json.gz", fuels)
        profiles = json.loads(gzip.decompress(utilities))["profiles"]
        for state in eia.AREA_FILES:
            name = f"utility-areas-{state}.json.gz"
            payload = Path(".cache", name).read_bytes()
            doc = json.loads(gzip.decompress(payload))
            expected = {
                k
                for k, p in profiles.items()
                if (p.get("territory") and p["state"].lower() == state)
                or p.get("territoryFile") == state
                or (state == "us" and (p.get("territoryFile") or p.get("territory")))
            }
            if (
                not expected
                or doc.get("state") != state.upper()
                or set(doc["areas"]) != expected
                or len(payload) > 4_200_000
            ):
                raise ValueError(f"Review {state} boundary file")
            z.writestr("dist/data/" + name, payload)
        overview = Path(".cache/national.json.gz").read_bytes()
        if len(overview) > 4_200_000:
            raise ValueError("Reduce overview size")
        z.writestr("dist/data/national.json.gz", overview)
        for region in (*eia.MARKETS, *eia.STATES):
            with gzip.open(f".cache/{region}.json.gz") as src:
                for name, blob in chunks(json.load(src), region).items():
                    z.writestr("dist/data/" + name + ".gz", blob)


if __name__ == "__main__":
    build()
