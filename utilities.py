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

import publishers
import service_areas
import utility_incentives
from utility_supplements import SOURCES, build_supplements

CACHE = Path(".cache/utilities")
ZEN = "https://zenodo.org/api/records/"
CENSUS = "https://www2.census.gov/geo/tiger/"
MN = "https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/util_eusa/FeatureServer/0"
FILES = {
    **SOURCES,
    **service_areas.FILES,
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
    "mnstate.geojson": (
        MN
        + "/query?where=1%3D1&outFields=objectid,full_name,elec_comp,type&orderByFields=objectid&outSR=4326&f=geojson",
        "4868998bcd4b3584a9510f8f7b4a846e2ca81a567d19e7a92826bf2716c946bb",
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
        if (uid, state, county) == (19876, "VA", "Bedford City"):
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
        # EIA still uses several dissolved Alaska census areas. Keep the
        # reported label without assigning a utility to a successor area.
        if state == "AK" and county in {
            "Not Applicable",
            "Prince of Wales Ketchikan",
            "Skagway Hoonah Angoon",
            "Valdez Cordova",
            "Wrangell Petersburg",
        }:
            p.setdefault("legacyAreas", []).append(county)
            continue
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
    for r in rows("Distribution_Systems", 1):
        if p := profiles.get(f"{r[1]}-{r[3]}"):
            p["circuits"] = [number(r[4]), number(r[5])]
    for r in rows("Net_Metering"):
        if (p := profiles.get(f"{r[2]}-{r[1]}")) and number(r[15]):
            p["programs"].append(
                {
                    "kind": "Solar net metering",
                    "ba": r[4],
                    "installations": r[15],
                    "solarMW": number(r[10]),
                    "basis": r[5],
                }
            )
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
                        "bySector": [number(v) for v in r[25:29]],
                        "enrolled": number(r[9]) if tab == "Demand_Response" else None,
                        "peakMW": number(r[24] if tab == "Demand_Response" else r[14]),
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


def attach_connections(directory):
    for r in rows("2___Plant_Y2025.xlsx", 2, 34):
        # System owner ID and owner state, not the host plant or operator.
        if p := directory.get(f"{r[29]}-{r[30]}"):
            p.setdefault("connections", []).append([r[2], r[3], r[6], r[28], number(r[31])])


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


# Reviewed Minnesota Commerce object ID -> EIA ID. Both inputs are checksum pinned.
# Do not infer a provider by nearest name, polygon or reported county.
# fmt: off
MN_MATCHES = {
    121: 20639, 127: 13488, 32: 13731, 39: 4346, 69: 20134, 179: 5574,
    1: 16181, 4: 11910, 5: 11332, 6: 7732, 7: 155, 8: 14107,
    9: 19157, 10: 15845, 11: 8459, 12: 10179, 13: 6151, 14: 14232,
    15: 887, 16: 9991, 17: 13700, 18: 20136, 19: 20430, 21: 6627,
    23: 14841, 24: 5692, 25: 1529, 26: 7292, 27: 10089, 28: 10697,
    29: 17836, 30: 13495, 31: 2316, 33: 2810, 35: 8319, 36: 5732,
    37: 150, 38: 689, 40: 16679, 41: 13781, 42: 12227, 43: 12900,
    44: 5841, 45: 12897, 46: 10037, 47: 5111, 48: 18063, 49: 4577,
    50: 3400, 51: 19947, 53: 19332, 54: 17862, 55: 15460, 56: 17320,
    57: 16285, 58: 1573, 59: 18047, 60: 12546, 61: 828, 62: 16284,
    63: 14246, 65: 5773, 66: 19237, 67: 1101, 68: 15041, 71: 18019,
    72: 27026, 73: 15348, 74: 17876, 75: 266, 76: 7494, 77: 7969,
    78: 9475, 79: 1883, 80: 19060, 81: 12647, 82: 7489, 83: 27422,
    84: 17824, 85: 13044, 86: 11731, 87: 11424, 88: 2182, 89: 15750,
    90: 16971, 91: 20737, 92: 20806, 93: 15665, 94: 2206, 95: 12286,
    96: 17074, 97: 9130, 98: 6138, 99: 10595, 100: 5015, 101: 7194,
    102: 8543, 103: 10040, 104: 17823, 105: 20837, 106: 3764, 107: 11482,
    108: 10814, 109: 11064, 110: 17267, 111: 29295, 113: 13048, 114: 17900,
    115: 8131, 117: 8307, 118: 174, 119: 9599, 120: 7460, 123: 1753,
    124: 12651, 125: 18820, 126: 16427, 129: 482, 130: 1353, 133: 13219,
    134: 3356, 136: 19321, 137: 19883, 138: 13815, 139: 40304, 140: 13730,
    142: 1871, 143: 691, 144: 2485, 145: 10609, 146: 10596, 147: 13465,
    148: 10618, 149: 7487, 150: 26934, 152: 16451, 153: 20110, 154: 295,
    155: 10685, 156: 2491, 157: 21013, 158: 16368, 159: 2138, 160: 14196,
    161: 10622, 162: 26939, 163: 9650, 164: 1233, 165: 6258, 166: 2412,
    167: 13684, 168: 15793, 169: 87, 170: 5575, 171: 14178, 172: 13480,
    173: 12894, 174: 29305, 175: 17550, 176: 25177, 177: 20996, 178: 1009,
    180: 15387, 181: 6782,
}
# fmt: on
MN_CHECKS = {
    "16181-MN": (-92.46, 44.023),
    "1009-MN": (-92.975, 43.667),
    "13781-MN": (-93.265, 44.978),
    "12647-MN": (-92.10, 46.786),
}


def match_areas(features, directory, counties, matches, state, checks):
    remaining = matches.copy()
    result = {}
    for f in features:
        attrs = f["properties"]
        oid = attrs["objectid"]
        if oid not in matches:
            continue
        key = f"{remaining.pop(oid)}-{state}"
        p = directory[key]
        g = sh.geometry.shape(f["geometry"])
        area = sh.union_all(
            [sh.geometry.shape(counties[i]["geometry"]) for i in publishers.review_counties(key, p)]
        )
        if (
            key in result
            or p["state"] != state
            or attrs["type"] not in ("Municipal", "Cooperative", "Investor-Owned")
            or attrs["type"].replace("-", " ").lower() != p["type"].lower()
            or g.geom_type not in {"Polygon", "MultiPolygon"}
            or g.is_empty
            or not g.is_valid
            or not g.area
            or (key in checks and not g.covers(sh.Point(*checks[key])))
            or g.intersection(area).area < 0.95 * g.area
        ):
            raise ValueError(f"Review {state} footprint {oid} {key}")
        result[key] = f["geometry"]
    if remaining or not checks.keys() <= result.keys():
        raise ValueError(f"Missing {state} areas")
    return result


def boundaries(directory, counties):
    city_area(directory, counties)
    src = json.loads((CACHE / "mnstate.geojson").read_bytes())
    if src.get("exceededTransferLimit") or len(src["features"]) != 181:
        raise ValueError("Incomplete Minnesota source")
    areas = match_areas(src["features"], directory, counties, MN_MATCHES, "MN", MN_CHECKS)
    payload = gzip.compress(
        json.dumps(
            {"state": "MN", "asOf": "2026-01-06", "areas": areas},
            allow_nan=False,
            separators=(",", ":"),
        ).encode(),
        mtime=0,
    )
    if not areas or len(payload) > 4200000:
        raise ValueError("Review Minnesota coverage and size")
    Path(".cache/utility-areas-mn.json.gz").write_bytes(payload)
    for key in areas:
        directory[key]["territoryFile"] = "mn"
    print("Minnesota", len(areas), len(payload))


def build(core_only=False):
    fetch(core_only)
    codes, counties = geography()
    directory = profiles(codes)
    boundaries(directory, counties)
    for state in service_areas.STATES:
        service_areas.build(state, CACHE, directory, counties)
    service_areas.national(CACHE, directory, counties)
    attach_generators(directory)
    attach_connections(directory)
    utility_incentives.attach(CACHE, directory)
    if not core_only:
        build_supplements(CACHE, directory)
    doc = {"year": 2025, "profiles": directory, "counties": counties}
    blob = gzip.compress(json.dumps(doc, allow_nan=False, separators=(",", ":")).encode(), mtime=0)
    if len(blob) > 4200000 or len(directory) != 3096:
        raise ValueError("Review size and coverage")
    Path(".cache/utilities.json.gz").write_bytes(blob)
    print(
        len(blob),
        len(directory),
        {
            k: sum(bool(p.get(k)) for p in directory.values())
            for k in ["sales", "programs", "territory", "territoryFile", "assets", "reliability"]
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
