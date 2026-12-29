"""Build a region from independent, locally cached public sources. No account required."""

import argparse
import datetime as dt
import gzip
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

import openpyxl
import shapefile
from shapely import set_precision, union_all
from shapely.geometry import box, mapping, shape

CACHE = Path(__file__).parent / ".cache"
PROFILE = json.loads(Path(__file__).with_name("texas.json").read_bytes())
REGION = PROFILE["region"]
FIPS = PROFILE["fips"]
FRAME = box(-117, 18, -82, 44)
# Alaska ends at 180° here. The few islands beyond it have no mapped lines.
FRAMES = {"alaska": box(-180, 50, -125, 72.5), "hawaii": box(-164, 16, -151, 25)}
QUERY = '[out:json][timeout:150];area["ISO3166-2"="US-TX"][admin_level=4]->.tx;way["power"="line"](area.tx);out geom; nwr["power"="substation"](area.tx);out center;'
URLS = {
    "osm.json": "https://overpass-api.de/api/interpreter?data=" + quote(QUERY),
    "plants.xlsx": "https://www.eia.gov/electricity/data/eia860m/xls/november_generator2026.xlsx",
    "county.zip": "https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_5m.zip",
    "place.zip": "https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_48_place_500k.zip",
    "road.zip": "https://www2.census.gov/geo/tiger/TIGER2025/PRISECROADS/tl_2025_48_prisecroads.zip",
    "terrain.zip": "https://naturalearth.s3.amazonaws.com/50m_raster/SR_50M.zip",
    "land.zip": "https://naturalearth.s3.amazonaws.com/50m_physical/ne_50m_land.zip",
}


def terrain_tiles(region):
    """Fixed map tiles covering a market."""
    f = json.loads(Path("scenes.json").read_text())[region]
    return [
        (f["z"], x, y)
        for x in range(f["x"], f["x"] + f["width"])
        for y in range(f["y"], f["y"] + f["height"])
    ]


def elevation(region, refresh=False):
    """Fetch the fixed set of AWS Terrain Tiles behind a market's 3D view."""
    CACHE.mkdir(exist_ok=True)
    for z, x, y in terrain_tiles(region):
        ensure(
            f"elevation-{z}-{x}-{y}.png",
            f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
            refresh,
        )


def ensure(file, url, refresh):
    target = CACHE / file
    if not target.exists() or refresh:
        print("Reading", file, flush=True)
        req = Request(
            url,
            headers={
                "User-Agent": "PulsixGrid/0.1 (+https://pulsixai.io)",
                "Accept-Encoding": "gzip",
            },
        )
        with urlopen(req, timeout=230) as response:
            body = response.read()
            if response.headers.get("Content-Encoding") == "gzip":
                body = gzip.decompress(body)
        if file == "osm.json" or file.startswith(("miso-", "osm-")):
            result = json.loads(body)
            if result.get("remark") or not result["elements"]:
                raise ValueError("Partial Overpass response")
        tmp = target.with_suffix(".tmp")
        tmp.write_bytes(body)
        tmp.replace(target)


def feature(geometry, **props):
    return {"type": "Feature", "properties": props, "geometry": geometry}


def point(lon, lat, **props):
    return feature({"type": "Point", "coordinates": [lon, lat]}, **props)


def osm_features(rows):
    lines, subs = [], []
    for row in rows:
        tags = row["tags"]
        volts = tags.get("voltage", "")
        kv = [int(v) / 1000 for v in volts.split(";") if v.isdigit() and int(v) > 0]
        props = {
            "name": tags.get("name") or tags.get("ref") or "",
            "operator": tags.get("operator", ""),
            "owner": tags.get("owner", ""),
            "kv": max(kv, default=None),
            "volts": volts,
            "ref": f"{row['type']}/{row['id']}",
        }
        if tags["power"] == "line":
            coords = [[p["lon"], p["lat"]] for p in row["geometry"]]
            lines.append(feature({"type": "LineString", "coordinates": coords}, **props))
        else:
            c = row.get("center", row)
            subs.append(point(c["lon"], c["lat"], **props))
    return lines, subs


def plants(rows, state=None, *, authority=None):
    grouped = {}
    codes = (authority,) if isinstance(authority, str) else authority
    for row in rows:
        if codes and row.get("Balancing Authority Code") not in codes:
            continue
        if state and row["Plant State"] != state:
            continue
        pid = str(row["Plant ID"])
        x, y = row["Longitude"], row["Latitude"]
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            continue
        item = grouped.setdefault(
            pid,
            point(
                x,
                y,
                ref=pid,
                name=row["Plant Name"],
                operator=row.get("Entity Name", ""),
                area=row["Balancing Authority Code"],
                mw=0,
                solarMW=0,
                technology=[],
            ),
        )
        props = item["properties"]
        capacity = float(row["Nameplate Capacity (MW)"])
        props["mw"] = round(props["mw"] + capacity, 3)
        if row.get("Energy Source Code") == "SUN" or str(row["Technology"]).startswith("Solar "):
            props["solarMW"] = round(props["solarMW"] + capacity, 3)
        if row["Technology"] not in props["technology"]:
            props["technology"].append(row["Technology"])
    for site in grouped.values():
        props = site["properties"]
        props["tech"] = " | ".join(props["technology"])
    return list(grouped.values())


def shapes(file, frame=FRAME):
    with shapefile.Reader(str(CACHE / file), encodingErrors="replace") as reader:
        for rec in reader.iterShapeRecords():
            geom = shape(rec.shape.__geo_interface__)
            if geom.intersects(frame):
                yield geom, rec.record.as_dict()


def geography(fips=(FIPS,), frame=FRAME):
    counties, places, states = [], [], {}
    for geom, props in shapes("county.zip", frame):
        state = props["STATEFP"]
        states.setdefault(state, []).append(geom)
        if state in fips:
            counties.append(feature(mapping(geom), name=props["NAMELSAD"], ref=props["GEOID"]))
    borders = [feature(mapping(union_all(group).boundary), state=s) for s, group in states.items()]
    land = [
        feature(mapping(set_precision(g.intersection(frame), 0.0001)))
        for g, _ in shapes("land.zip", frame)
    ]
    roads = []
    return {
        "roads": roads,
        "counties": counties,
        "places": places,
        "borders": borders,
        "land": land,
    }


def add_context(data, frame, state=None, fips=FIPS, refresh=False):
    for key in ["place", "road"]:
        name = f"{key}-{state}.zip" if state else f"{key}.zip"
        ensure(name, URLS[key + ".zip"].replace("_48_", f"_{fips}_"), refresh)
        for g, props in shapes(name, frame):
            if key == "place":
                p = g.representative_point()
                label = props["NAME"] + (", " + state if state else "")
                data["places"].append(
                    point(round(p.x, 6), round(p.y, 6), name=label, ref=props["GEOID"])
                )
            else:
                data["roads"].append(
                    feature(
                        mapping(set_precision(g.simplify(0.00035 if state else 0.00013), 0.00001))
                    )
                )


def inventory(**filters):
    book = openpyxl.load_workbook(CACHE / "plants.xlsx", read_only=True, data_only=True)
    rows = book["Operating"].iter_rows(min_row=3, values_only=True)
    keys = next(rows)
    sites = plants((dict(zip(keys, r, strict=True)) for r in rows), **filters)
    book.close()
    return sites


def build(refresh):
    CACHE.mkdir(exist_ok=True)
    for name, url in URLS.items():
        if name not in ("place.zip", "road.zip"):
            ensure(name, url, refresh)
    elevation("texas", refresh)
    osm = json.loads((CACHE / "osm.json").read_bytes())
    lines, subs = osm_features(osm["elements"])
    data = dict(lines=lines, stations=subs, plants=inventory(state=REGION), **geography())
    add_context(data, FRAME, refresh=refresh)
    if not all(data.values()) or len(data["counties"]) != PROFILE["counties"]:
        raise ValueError("Incomplete Texas layers")
    save(data, REGION, osm["osm3s"]["timestamp_osm_base"], "texas")


def regional_build(region, refresh):
    """Map state context separately from EIA balancing authority membership."""
    profile = json.loads(Path(__file__).with_name(f"{region}.json").read_bytes())
    states = profile["states"]
    frame = FRAMES.get(region, box(-130, 18, -63, 55))
    CACHE.mkdir(exist_ok=True)
    for name in ["county.zip", "land.zip", "terrain.zip", "plants.xlsx"]:
        ensure(name, URLS[name], refresh)
    elevation(region, refresh)
    data = geography(set(states.values()), frame)
    data.update(lines=[], stations=[])
    dates = []
    seen = set()
    for state, fips in states.items():
        file = f"osm-{state}.json"
        legacy = CACHE / f"miso-{state}.json"
        if not refresh and legacy.exists() and not (CACHE / file).exists():
            file = legacy.name
        ensure(
            file,
            URLS["osm.json"].split("?")[0]
            + "?data="
            + quote(QUERY.replace("US-TX", "US-" + state)),
            refresh,
        )
        doc = json.loads((CACHE / file).read_bytes())
        if doc.get("remark") or not doc["elements"]:
            raise ValueError("Partial OSM response for " + state)
        dates.append(doc["osm3s"]["timestamp_osm_base"])
        for key, features in zip(("lines", "stations"), osm_features(doc["elements"]), strict=True):
            for f in features:
                ref = f["properties"]["ref"]
                if ref not in seen:
                    data[key].append(f)
                    seen.add(ref)
        add_context(data, frame, state, fips, refresh)
        print("Prepared", state, flush=True)
    if region in FRAMES:
        # These states have no balancing authority code to go by.
        data["plants"] = inventory(state=next(iter(states)))
    else:
        data["plants"] = inventory(authority=profile.get("authorities", [profile["market"]]))
    if not all(data.values()) or {f["properties"]["ref"][:2] for f in data["counties"]} != set(
        states.values()
    ):
        raise ValueError(f"Incomplete {region} layers")
    save(data, profile["region"], min(dates), region)


def save(data, region, osm_date, stem):
    result = {
        "region": region,
        "osm": osm_date,
        "built": dt.datetime.now(dt.UTC).isoformat(),
        "eia": "November 2026",
        "counts": {key: len(rows) for key, rows in data.items()},
        "layers": data,
    }
    print(result["counts"])
    path = CACHE / f"{stem}.json.tmp"
    path.write_bytes(
        gzip.compress(
            json.dumps(result, separators=(",", ":"), allow_nan=False).encode(), compresslevel=5
        )
    )
    path.replace(CACHE / f"{stem}.json.gz")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--refresh", action="store_true", help="Replace cached source extracts")
    parser.add_argument(
        "--region",
        choices=[
            "texas",
            "miso",
            "spp",
            "pjm",
            "caiso",
            "nyiso",
            "isone",
            "alaska",
            "hawaii",
            "national",
        ],
        default="texas",
    )
    parser.add_argument(
        "--elevation", action="store_true", help="Only fetch terrain for the 3D view of a region"
    )
    args = parser.parse_args()
    if args.elevation and args.region != "national":
        elevation(args.region, args.refresh)
    elif args.region == "national":
        from national import build_overview

        build_overview(args.refresh)
    elif args.region == "texas":
        build(args.refresh)
    else:
        regional_build(args.region, args.refresh)
