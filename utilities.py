"""Build the public utility directory and optional profile data from pinned public sources."""

import argparse
import gzip
import hashlib
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

import openpyxl
import shapefile
import shapely as sh

from utility_supplements import SOURCES, build_supplements

CACHE = Path(".cache/utilities")
ZEN = "https://zenodo.org/api/records/"
CENSUS = "https://www2.census.gov/geo/tiger/"
MN = "https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/util_eusa/FeatureServer/0"
FILES = {
    **SOURCES,
    "austin-energy.geojson": (
        "https://services.arcgis.com/0L95CJ0VTaxqcmED/arcgis/rest/services/UTILITIESCOMMUNICATION_austin_energy_service_area/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
        "fc95677d36c19ebd75fee4e90f627e21dfc4abde2a67f81a68016f5d789f16ad",
    ),
    "raw.zip": (
        ZEN + "23241340/files/eia861-2025.zip/content",
        "f59f6c732bf685fe0a1591b32227f5ce572dc0dfd26bb5caaeed128ac4e3a396",
    ),
    "860.zip": (
        ZEN + "22710654/files/eia860-2025.zip/content",
        "2b27929d26cc1da9ad6a530da1cac6718cd8496098ee560c4d47cfffd96d08ba",
    ),
    "county.zip": (
        CENSUS + "GENZ2024/shp/cb_2024_us_county_5m.zip",
        "a867f8734059b45d1d54a0ba56189dd7e73c42eb451418fa56de44c35232614b",
    ),
    "oldcounty.zip": (
        CENSUS + "GENZ2021/shp/cb_2021_us_county_5m.zip",
        "27444a787c0fb9c38f665293e99f7d527b7a5b4cef7a87aa3360d467be54ce38",
    ),
    "mnpilot.json": (
        MN
        + "/query?objectIds=1,178&outFields=objectid,full_name,elec_comp&type=standard&returnGeometry=true&outSR=4326&geometryPrecision=6&f=geojson",
        "c79fbf01c0b429827743e223109919fd3d573cffc23337fd51e11839e8b0b53d",
    ),
}


def fetch(core_only=False):
    CACHE.mkdir(exist_ok=True, parents=True)
    for name, (url, digest) in FILES.items():
        if core_only and name in SOURCES:
            continue
        f = CACHE / name
        if not f.exists():
            with urlopen(url, timeout=120) as response:
                blob = response.read(50_000_000)
        else:
            blob = f.read_bytes()
        if hashlib.sha256(blob).hexdigest() != digest:
            raise ValueError(f"Review changed source {name}")
        if not f.exists():
            f.write_bytes(blob)


def rows(table, skip=3, limit=None):
    annual = table.endswith(".xlsx")
    with (
        ZipFile(CACHE / ("860.zip" if annual else "raw.zip")) as z,
        z.open(table if annual else table + "_2025.xlsx") as f,
    ):
        book = openpyxl.load_workbook(f, read_only=True, data_only=True)
        yield from book.worksheets[0].iter_rows(min_row=skip + 1, max_col=limit, values_only=True)
        book.close()


def number(v):
    return v if isinstance(v, (int, float)) else None


def average(revenue, mwh):
    # Thousand dollars per MWh to cents per kWh.
    if number(revenue) is not None and revenue >= 0 and number(mwh) and mwh > 0:
        return round(100 * revenue / mwh, 2)


def normalize(n):
    return re.sub("[^a-z]", "", unicodedata.normalize("NFD", n).lower()).replace("saint", "st")


def geography():
    codes = {}
    counties = {}
    for file in ["county", "oldcounty"]:
        with shapefile.Reader(str(CACHE / (file + ".zip"))) as reader:
            for f in reader.iterShapeRecords():
                r = f.record
                state = r.STUSPS
                if (state == "CT") != (file == "oldcounty") or state in {
                    "AK",
                    "HI",
                    "PR",
                    "AS",
                    "MP",
                    "GU",
                    "VI",
                }:
                    continue
                name = r.NAMELSAD if r.NAMELSAD.endswith(" city") else r.NAME
                key = (state, normalize(name))
                if key in codes:
                    raise ValueError(key)
                codes[key] = r.GEOID
                geo = sh.geometry.shape(f.shape.__geo_interface__)
                counties[r.GEOID] = {
                    "name": r.NAMELSAD,
                    "state": state,
                    "geometry": sh.geometry.mapping(sh.set_precision(geo.simplify(0.003), 0.00001)),
                }
    return codes, counties


def profiles(codes):
    ownership = {r[1]: r[5] for r in rows("Frame", 1)}
    profiles = {}
    for _, uid, name, _, state, county in rows("Service_Territory", 1):
        if state in {"AK", "HI"} or (uid, state, county) == (19876, "VA", "Bedford City"):
            continue
        key = f"{uid}-{state}"
        p = profiles.setdefault(
            key,
            {
                "name": name,
                "id": uid,
                "state": state,
                "type": ownership[uid],
                "counties": [],
                "markets": [],
                "sales": [],
                "reliability": [],
                "programs": [],
                "assets": [],
            },
        )
        code = codes[state, normalize(county)]
        if code in p["counties"]:
            raise ValueError(key)
        p["counties"].append(code)
    for r in rows("Utility_Data", 2):
        if p := profiles.get(f"{r[1]}-{r[3]}"):
            p["markets"] = [
                market
                for market, v in zip(
                    ["CAISO", "ERCOT", "PJM", "NYISO", "SPP", "MISO", "ISO-NE"],
                    r[14:21],
                    strict=True,
                )
                if v == "Y"
            ]
    for tab in ["Sales_Ult_Cust", "Delivery_Companies"]:
        for r in rows(tab):
            p = profiles.get(f"{r[1]}-{r[6]}")
            if not p or r[3] not in ("A", "C") or not (number(r[23]) or number(r[22])):
                continue
            p["sales"].append(
                {
                    "service": r[4],
                    "ba": r[8],
                    "imputed": r[5] == "I",
                    "customers": number(r[23]),
                    "mwh": number(r[22]),
                    "rates": [average(r[i], r[i + 1]) for i in (9, 12, 15, 21)],
                }
            )
    for r in rows("Short_Form", 1):
        if p := profiles.get(f"{r[1]}-{r[4]}"):
            if p["sales"]:
                raise ValueError("Overlapping short and full schedules")
            p["sales"].append(
                {
                    "service": "Short form",
                    "ba": r[5],
                    "customers": number(r[8]),
                    "mwh": number(r[7]),
                    "rates": [None, None, None, average(r[6], r[7])],
                }
            )
    for r in rows("Reliability"):
        if p := profiles.get(f"{r[1]}-{r[3]}"):
            for j, std in [(5, "IEEE"), (17, "Other")]:
                if number(r[j]) is not None:
                    p["reliability"].append([std, *[number(r[j + i]) for i in (0, 1, 3, 4)]])
    for tab in ["Energy_Efficiency", "Demand_Response"]:
        for r in rows(tab):
            if p := profiles.get(f"{r[1]}-{r[3]}"):
                p["programs"].append(
                    {
                        "kind": tab.replace("_", " "),
                        "ba": r[4],
                        "incentives": number(r[29]),
                        "savings": number(r[9 if tab == "Energy_Efficiency" else 14]),
                    }
                )
    for r in rows("Dynamic_Pricing"):
        if p := profiles.get(f"{r[1]}-{r[4]}"):
            for i, label in enumerate(
                [
                    "Time of use",
                    "Real time",
                    "Variable peak",
                    "Critical peak pricing",
                    "Critical peak rebate",
                ]
            ):
                sectors = [
                    s
                    for s, v in zip(
                        ["Residential", "Commercial", "Industrial", "Transportation"],
                        r[11 + i * 4 : 15 + i * 4],
                        strict=True,
                    )
                    if v == "Y"
                ]
                if sectors:
                    p["programs"].append({"kind": label, "ba": r[5], "sectors": sectors})
    return profiles


def attach_generators(directory):
    shares = defaultdict(list)
    for r in rows("4___Owner_Y2025.xlsx", 2, 14):
        shares[r[2], r[5]].append((r[12], number(r[13])))
    by_id = defaultdict(list)
    for p in directory.values():
        by_id[p["id"]].append(p)
    for r in rows("3_1_Generator_Y2025.xlsx", 2, 16):
        owners = shares.get((r[2], r[6]), [])
        if not owners and r[10] == "S":
            owners = [(r[0], 1)]
        for uid in {r[0], *(owner for owner, _ in owners)}:
            if uid not in by_id:
                continue
            fractions = [fraction for owner, fraction in owners if owner == uid]
            share = fractions[0] if len(fractions) == 1 else None
            if share is not None and not 0 <= share <= 1:
                raise ValueError("Check owner fraction")
            for p in by_id[uid]:
                p["assets"].append([r[2], r[3], r[4], str(r[6]), number(r[15]), uid == r[0], share])


def city_area(directory, counties):
    # City of Austin, public-domain geographic reference. No PUCT/Platts data.
    raw = json.loads((CACHE / "austin-energy.geojson").read_bytes())
    (feature,) = raw["features"]
    g = sh.geometry.shape(feature["geometry"])
    p = directory["1015-TX"]
    footprint = sh.union_all([sh.geometry.shape(counties[i]["geometry"]) for i in p["counties"]])
    if (
        p["name"] != "Austin Energy"
        or not g.is_valid
        or g.geom_type not in {"Polygon", "MultiPolygon"}
        or not g.covers(sh.Point(-97.7431, 30.2672))
        or g.covers(sh.Point(-97.678, 30.633))
        or g.intersection(footprint).area < 0.95 * g.area
    ):
        raise ValueError("Review Austin Energy area")
    p["territory"] = feature["geometry"]


def boundaries(directory, counties):
    city_area(directory, counties)
    expected = {
        1: ("Rochester Public Utilities", "16181-MN", -92.46, 44.023),
        178: ("Austin Utilities", "1009-MN", -92.975, 43.667),
    }
    for f in json.loads((CACHE / "mnpilot.json").read_bytes())["features"]:
        name, key, x, y = expected.pop(f["properties"]["objectid"])
        g = sh.geometry.shape(f["geometry"])
        p = directory[key]
        area = sh.union_all([sh.geometry.shape(counties[i]["geometry"]) for i in p["counties"]])
        if (
            name != f["properties"]["full_name"]
            or not g.is_valid
            or not g.covers(sh.Point(x, y))
            or g.intersection(area).area < 0.95 * g.area
        ):
            raise ValueError(f"Review Minnesota footprint {name}")
        p["territory"] = f["geometry"]
    if expected:
        raise ValueError("Missing pilot areas")


def build(core_only=False):
    fetch(core_only)
    codes, counties = geography()
    directory = profiles(codes)
    boundaries(directory, counties)
    attach_generators(directory)
    if not core_only:
        build_supplements(CACHE, directory)
    doc = {"year": 2025, "profiles": directory, "counties": counties}
    blob = gzip.compress(json.dumps(doc, allow_nan=False, separators=(",", ":")).encode(), mtime=0)
    if len(blob) > 4200000 or len(directory) != 3026:
        raise ValueError("Review size and coverage")
    Path(".cache/utilities.json.gz").write_bytes(blob)
    print(
        len(blob),
        len(directory),
        {
            k: sum(bool(p.get(k)) for p in directory.values())
            for k in ["sales", "programs", "territory", "assets", "reliability"]
        },
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--core-only",
        action="store_true",
        help="Skip rate and FERC downloads for local map development",
    )
    build(core_only=parser.parse_args().core_only)
