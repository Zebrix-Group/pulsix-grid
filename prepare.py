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
        if file == "osm.json":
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


def plants(rows, state):
    grouped = {}
    for row in rows:
        if row["Plant State"] != state:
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
                technology=[],
            ),
        )
        props = item["properties"]
        props["mw"] = round(props["mw"] + float(row["Nameplate Capacity (MW)"]), 3)
        if row["Technology"] not in props["technology"]:
            props["technology"].append(row["Technology"])
    for site in grouped.values():
        props = site["properties"]
        props["tech"] = " | ".join(props["technology"])
    return list(grouped.values())


def shapes(file):
    with shapefile.Reader(str(CACHE / file), encodingErrors="replace") as reader:
        for rec in reader.iterShapeRecords():
            geom = shape(rec.shape.__geo_interface__)
            if geom.intersects(FRAME):
                yield geom, rec.record.as_dict()


def geography():
    counties, places, states = [], [], {}
    for geom, props in shapes("county.zip"):
        state = props["STATEFP"]
        states.setdefault(state, []).append(geom)
        if state == FIPS:
            counties.append(feature(mapping(geom), name=props["NAMELSAD"], ref=props["GEOID"]))
    borders = [feature(mapping(union_all(group).boundary), state=s) for s, group in states.items()]
    for geom, props in shapes("place.zip"):
        p = geom.representative_point()
        places.append(point(round(p.x, 6), round(p.y, 6), name=props["NAME"], ref=props["GEOID"]))
    land = [
        feature(mapping(set_precision(g.intersection(FRAME), 0.0001)))
        for g, _ in shapes("land.zip")
    ]
    roads = [
        feature(mapping(set_precision(g.simplify(0.00013), 0.00001))) for g, _ in shapes("road.zip")
    ]
    return {
        "roads": roads,
        "counties": counties,
        "places": places,
        "borders": borders,
        "land": land,
    }


def build(refresh):
    CACHE.mkdir(exist_ok=True)
    for name, url in URLS.items():
        ensure(name, url, refresh)
    osm = json.loads((CACHE / "osm.json").read_bytes())
    lines, subs = osm_features(osm["elements"])
    book = openpyxl.load_workbook(CACHE / "plants.xlsx", read_only=True, data_only=True)
    rows = book["Operating"].iter_rows(min_row=3, values_only=True)
    keys = next(rows)
    sites = plants((dict(zip(keys, r, strict=True)) for r in rows), REGION)
    book.close()
    data = dict(lines=lines, stations=subs, plants=sites, **geography())
    if not all(data.values()) or len(data["counties"]) != PROFILE["counties"]:
        raise ValueError("Incomplete Texas layers")
    result = {
        "region": REGION,
        "osm": osm["osm3s"]["timestamp_osm_base"],
        "built": dt.datetime.now(dt.UTC).isoformat(),
        "eia": "November 2026",
        "counts": {key: len(rows) for key, rows in data.items()},
        "layers": data,
    }
    print(result["counts"])
    path = CACHE / "texas.json.tmp"
    path.write_bytes(
        gzip.compress(
            json.dumps(result, separators=(",", ":"), allow_nan=False).encode(), compresslevel=5
        )
    )
    path.replace(CACHE / "texas.json.gz")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--refresh", action="store_true", help="Replace cached source extracts")
    build(parser.parse_args().refresh)
