"""Public boundary sources and reviewed provider matches. See UTILITIES.md."""

import gzip
import json
from collections import defaultdict

import shapely as sh

# Each tuple pins the exact publisher query, digest, provider field and row count.
STATES = {
    "ia": (
        "https://services.arcgis.com/vPD5PVLI6sfkZ5E4/arcgis/rest/services/Electrical_Service_Boundaries/FeatureServer/14/query?where=1%3D1&outFields=OBJECTID,Owner&orderByFields=OBJECTID&outSR=4326&f=geojson",
        "414afdb5ae3b23dcf52c00f7397f3e452ba95bb6427c0204069c05c59684b35d",
        "Owner",
        1361,
    ),
    "in": (
        "https://gisdata.in.gov/server/rest/services/Hosted/IURC_Prod_Boundaries_View/FeatureServer/0/query?where=1%3D1&outFields=objectid,utilityname&orderByFields=objectid&outSR=4326&f=geojson",
        "0643292d289f42ccc9be75dcb6173413ac23bf123800fe9ef79f7ebf2769df2d",
        "utilityname",
        130,
    ),
    "ut": (
        "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/ElectricalService/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,PROVIDER&orderByFields=OBJECTID&outSR=4326&f=geojson",
        "056840b2b96274708a16dca815cac18f405f1c9b0365146726b280f182df747e",
        "PROVIDER",
        46,
    ),
    "ky": (
        "https://services3.arcgis.com/ghsX9CKghMvyYjBU/arcgis/rest/services/Ky_PSC_Electric_Service_Area_Boundaries_WM/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,COMPANY_NA&orderByFields=OBJECTID&outSR=4326&f=geojson",
        "3b08e0047e1186191380e4fbc6f3664126f4d6f42ddb8809678d492fc918a042",
        "COMPANY_NA",
        1279,
    ),
    "mi": (
        "https://services3.arcgis.com/943LBv9FP414WfDO/arcgis/rest/services/ELECTRIC_UTILITY_SERVICE_AREA_MI_WFL1/FeatureServer/16/query?where=1%3D1&outFields=OBJECTID,Name&orderByFields=OBJECTID&outSR=4326&f=geojson",
        "890871adc80d1ca83e06a98d714be6052769ec1d3daf375d639d7b071b5a2151",
        "Name",
        57,
    ),
    "vt": (
        "https://maps.vcgi.vermont.gov/arcgis/rest/services/PSD_services/OPENDATA_PSD_LAYERS_SP_NOCACHE_v1/MapServer/40/query?where=1%3D1&outFields=OBJECTID,COMPANYNAM&orderByFields=OBJECTID&outSR=4326&f=geojson",
        "0655202228b55cd8dd25daaef3e72c4118d585000db4675c41e80b70eb09fa4a",
        "COMPANYNAM",
        17,
    ),
}

FILES = {f"{k}-electric-areas.geojson": (url, digest) for k, (url, digest, _, _) in STATES.items()}

# Each key is the lowest object ID among records with the same publisher name.
# IDs are local to one snapshot. Review every association when refreshing it.
# fmt: off
PROVIDERS = {
    "ia": {
        1: 471, 2: 15291, 3: 8319, 4: 12450, 5: 7720, 6: 3314,
        7: 3722, 8: 18446, 9: 6168, 10: 16611, 13: 17643, 14: 22646,
        15: 11788, 17: 19437, 23: 4040, 24: 942, 26: 13684, 27: 14202,
        28: 11298, 30: 20951, 32: 17260, 33: 8283, 36: 49986, 39: 6112,
        45: 6258, 53: 5588, 57: 11053, 58: 9425, 61: 1968, 65: 3111,
        66: 60080, 72: 7303, 75: 2652, 85: 329, 88: 12642, 100: 7750,
        116: 5605, 118: 6782, 125: 13675, 139: 26765, 185: 7864, 223: 6722,
        329: 19157, 349: 12341, 598: 9417, 1173: 7442, 1174: 700, 1175: 16932,
        1176: 6579, 1177: 10606, 1178: 10881, 1179: 18201, 1181: 2809, 1182: 7424,
        1183: 4919, 1185: 9275, 1186: 10181, 1187: 149, 1188: 10908, 1189: 19062,
        1191: 18177, 1192: 554, 1193: 8288, 1194: 17264, 1195: 198, 1196: 14159,
        1197: 17046, 1198: 8122, 1199: 965, 1200: 40390, 1201: 11141, 1202: 5742,
        1203: 995, 1204: 10617, 1205: 2287, 1206: 12839, 1209: 13382, 1211: 10769,
        1212: 6496, 1213: 15180, 1214: 8610, 1215: 15846, 1216: 20379, 1217: 20364,
        1218: 7443, 1219: 17141, 1221: 16628, 1222: 14577, 1223: 15377, 1224: 20380,
        1225: 5529, 1227: 19843, 1228: 16992, 1229: 11609, 1230: 14132, 1231: 14201,
        1232: 14645, 1234: 20835, 1235: 16206, 1236: 10706, 1237: 3900, 1238: 20396,
        1239: 20604, 1241: 2600, 1242: 3137, 1243: 1515, 1244: 11611, 1245: 16528,
        1246: 15349, 1248: 11093, 1249: 15862, 1250: 13468, 1251: 13038, 1252: 20949,
        1255: 4304, 1256: 20259, 1258: 27269, 1260: 5827, 1261: 4305, 1262: 18231,
        1263: 14433, 1264: 3203, 1265: 7743, 1266: 5155, 1267: 7486, 1268: 14473,
        1269: 16211, 1270: 6127, 1271: 18301, 1272: 5998, 1274: 12541, 1275: 10608,
        1276: 4791, 1277: 8847, 1278: 5563, 1279: 10650, 1280: 1869, 1281: 5056,
        1283: 11568, 1285: 12114, 1286: 18204, 1287: 7837, 1289: 432, 1290: 10784,
        1291: 6759, 1292: 13444, 1293: 1002, 1294: 20789, 1297: 18947, 1298: 682,
        1300: 2183, 1301: 7295, 1303: 11581, 1305: 723, 1306: 405, 1307: 10172,
        1310: 15751, 1311: 20214, 1312: 5076, 1314: 13990, 1315: 10542, 1320: 19865,
        1321: 10265, 1323: 4375, 1325: 14166, 1326: 6501, 1327: 7626, 1328: 20846,
        1332: 18014, 1334: 182, 1336: 309, 1338: 1172, 1339: 17783, 1344: 20025,
        1345: 9230,
    },
    "in": {
        1: 157, 2: 636, 3: 994, 4: 1028, 5: 1119, 6: 1283,
        7: 1896, 8: 24753, 9: 2192, 10: 2289, 11: 2304, 14: 3323,
        15: 22822, 16: 4007, 17: 4429, 18: 4508, 19: 4799, 20: 4848,
        21: 4960, 22: 5392, 23: 5394, 24: 15470, 25: 5071, 26: 5655,
        27: 6276, 28: 6425, 29: 6707, 30: 6848, 31: 6970, 32: 6993,
        33: 6907, 35: 7627, 36: 7907, 37: 8179, 40: 8466, 41: 9088,
        42: 9324, 43: 9273, 44: 9576, 45: 9646, 46: 9665, 47: 9667,
        48: 9666, 49: 9778, 50: 9999, 51: 10330, 52: 10407, 53: 10448,
        54: 10568, 55: 10562, 56: 10798, 57: 9613, 58: 10961, 59: 11055,
        60: 11142, 61: 11767, 62: 12406, 63: 12476, 64: 12377, 65: 12674,
        67: 13782, 68: 13566, 69: 8000, 70: 13647, 71: 20603, 73: 14160,
        74: 14471, 76: 14839, 77: 15860, 78: 15989, 79: 16068, 80: 16219,
        81: 17038, 82: 16830, 83: 12929, 84: 17589, 85: 17599, 86: 19445,
        87: 17790, 88: 18100, 89: 18250, 90: 18538, 91: 18887, 92: 18940,
        93: 18942, 94: 789, 95: 1208, 96: 3230, 97: 3815, 98: 4486,
        100: 6735, 101: 13423, 102: 14435, 103: 14659, 104: 15116, 105: 20122,
        106: 20730, 107: 19227, 108: 19667, 110: 19771, 112: 20111, 113: 20139,
        114: 20226, 116: 20216, 117: 25295, 118: 20792,
    },
    "ut": {
        1: 11135, 2: 9163, 3: 2220, 4: 12928, 5: 10063, 6: 2010,
        7: 10879, 9: 13388, 10: 6154, 11: 14198, 12: 13037, 13: 17844,
        14: 14022, 15: 11588, 16: 8714, 17: 12797, 18: 1434, 19: 14443,
        20: 40433, 21: 16648, 22: 2215, 23: 66058, 24: 15444, 26: 13137,
        27: 8366, 28: 14354, 30: 13073, 31: 12866, 34: 17732, 37: 17845,
        45: 17874, 46: 9128,
    },
    "ky": {
        1: 6840, 2: 8548, 4: 10171, 6: 7174, 7: 13138, 9: 17564,
        23: 9697, 28: 6718, 30: 11871, 32: 16459, 33: 1582, 34: 8846,
        35: 1201, 37: 1205, 40: 4341, 42: 19162, 43: 1387, 44: 2056,
        45: 7270, 48: 20377, 51: 4622, 55: 9605, 58: 6194, 70: 14371,
        74: 15386, 79: 9575, 88: 9964, 99: 18498, 137: 15443, 140: 11488,
        154: 13651, 157: 1708, 159: 22053, 161: 1886, 162: 12243, 164: 11249,
        165: 3687, 168: 11011, 169: 16587, 172: 6708, 173: 17044, 181: 20130,
        184: 49998, 218: 9292, 223: 14268, 235: 690, 243: 13577, 252: 14459,
        256: 14103, 271: 6442, 274: 14251, 276: 19716, 277: 20731, 279: 6178,
        283: 7558, 313: 8449, 314: 19446,
    },
    "mi": {
        1: 3436, 2: 9324, 3: 19578, 4: 305, 5: 1367, 7: 12377,
        8: 14156, 9: 18895, 10: 19396, 11: 11701, 13: 4604, 14: 19975,
        15: 13352, 16: 38084, 17: 4792, 18: 13780, 19: 5109, 20: 392,
        21: 7265, 22: 13826, 23: 18074, 24: 19125, 25: 3384, 26: 5630,
        27: 3415, 28: 8083, 29: 11268, 30: 10508, 31: 17562, 32: 18252,
        33: 7483, 34: 4562, 35: 8723, 36: 13525, 37: 10704, 38: 21048,
        40: 16873, 41: 1196, 42: 1366, 43: 17886, 44: 8205, 45: 3915,
        47: 14581, 48: 14867, 49: 15340, 51: 15246, 52: 21158, 53: 11713,
        54: 8631, 55: 5343, 56: 4254, 58: 60631,
    },
    "vt": {
        1: 2548, 3: 18371, 5: 5915, 6: 8104, 7: 9144, 8: 9610,
        9: 9806, 11: 12989, 12: 13789, 13: 14261, 14: 27316, 15: 19791,
        16: 20151, 17: 7601,
    },
}
# fmt: on

CHECKS = {
    "554-IA": (-93.62, 42.026),
    "12341-IA": (-93.62, 41.59),
    "9273-IN": (-86.158, 39.768),
    "15470-IN": (-86.53, 39.17),
    "2548-VT": (-73.212, 44.475),
    "7601-VT": (-72.578, 44.26),
    "11249-KY": (-85.76, 38.25),
    "10171-KY": (-84.50, 38.044),
    "5109-MI": (-83.045, 42.331),
    "10704-MI": (-84.55, 42.733),
    "14354-UT": (-111.89, 40.76),
    "15444-UT": (-111.658, 40.234),
}


def polygonal(shape):
    if shape.geom_type in {"Polygon", "MultiPolygon"}:
        return shape
    return sh.union_all(
        [g for g in sh.get_parts(shape) if g.geom_type in {"Polygon", "MultiPolygon"}]
    )


def groups(features, field):
    grouped = defaultdict(list)
    for f in features:
        attrs = f["properties"]
        oid = attrs.get("OBJECTID", attrs.get("objectid"))
        name = (attrs[field] or "").strip()
        if name:
            grouped[name].append((oid, f["geometry"]))
    return {min(i for i, _ in rows): (name, rows) for name, rows in grouped.items()}


def geometry(rows, state):
    parts = []
    for oid, g in rows:
        if not g and state == "ia" and oid == 1170:
            # Publisher's empty row has no spatial extent.
            continue
        shape = sh.geometry.shape(g)
        if shape.geom_type not in {"Polygon", "MultiPolygon"} or shape.is_empty:
            raise ValueError(f"Invalid shape {oid}")
        if not shape.is_valid:
            repaired = polygonal(sh.make_valid(shape))
            # ArcGIS may encode holes as counter-wound nested shells.
            # Compare against signed ring area, not the invalid polygon sum.
            expected = abs(
                sum(
                    (1 if sh.is_ccw(r) else -1) * sh.Polygon(r).area
                    for poly in sh.get_parts(shape)
                    for r in (poly.exterior, *poly.interiors)
                )
            )
            if abs(repaired.area - expected) > max(1e-12, expected * 0.0001):
                raise ValueError(f"Repair exceeds tolerance {oid}")
            shape = repaired
        parts.append(shape)
    g = sh.union_all(parts)
    if state == "ky":
        original = g
        g = g.simplify(0.00007, preserve_topology=True)
        if abs(original.area - g.area) > original.area * 0.01:
            raise ValueError("Review Kentucky simplification")
    if g.is_empty or g.geom_type not in {"Polygon", "MultiPolygon"} or not g.is_valid or not g.area:
        raise ValueError("Invalid service area")
    return g


def build(state, cache, directory, counties):
    _, _, field, count = STATES[state]
    doc = json.loads((cache / f"{state}-electric-areas.geojson").read_bytes())
    if doc.get("exceededTransferLimit") or len(doc["features"]) != count:
        raise ValueError(f"Incomplete {state} territory file")
    features = groups(doc["features"], field)
    areas = {}
    for oid, uid in PROVIDERS[state].items():
        key = f"{uid}-{state.upper()}"
        p = directory[key]
        name, rows = features[oid]
        g = geometry(rows, state)
        if key in CHECKS and not g.covers(sh.Point(*CHECKS[key])):
            raise ValueError(f"Review {name} reference point")
        footprint = sh.union_all(
            [sh.geometry.shape(counties[i]["geometry"]) for i in p["counties"]]
        )
        if (
            key in areas
            or p["state"] != state.upper()
            or g.intersection(footprint).area < 0.95 * g.area
        ):
            raise ValueError(f"Review {state} territory {oid}")
        areas[key] = sh.geometry.mapping(g)
    if any(key.endswith("-" + state.upper()) and key not in areas for key in CHECKS):
        raise ValueError("Missing reference area")
    write_areas(state, cache, areas)
    for key in areas:
        directory[key]["territoryFile"] = state


def write_areas(state, cache, areas):
    payload = gzip.compress(
        json.dumps(
            {"state": state.upper(), "areas": areas, "asOf": "2026-12-28"},
            separators=(",", ":"),
            allow_nan=False,
        ).encode(),
        mtime=0,
    )
    print(state, len(areas), len(payload), flush=True)
    if not areas or len(payload) > 4200000:
        raise ValueError("Review boundary size")
    (cache.parent / f"utility-areas-{state}.json.gz").write_bytes(payload)


def national(cache, directory):
    # Only the national preview is generalized. A selection loads the state file.
    overview = {k: p["territory"] for k, p in directory.items() if p.get("territory")}
    for state in sorted({p["territoryFile"] for p in directory.values() if p.get("territoryFile")}):
        doc = json.loads(
            gzip.decompress((cache.parent / f"utility-areas-{state}.json.gz").read_bytes())
        )
        for key, geometry in doc["areas"].items():
            g = sh.geometry.shape(geometry)
            reduced = g.simplify(0.002, preserve_topology=True)
            if not reduced.is_valid or abs(g.area - reduced.area) > g.area * 0.03:
                reduced = g.simplify(0.00015, preserve_topology=True)
            if not reduced.is_valid or abs(g.area - reduced.area) > g.area * 0.03:
                reduced = g
            overview[key] = sh.geometry.mapping(reduced)
    write_areas("us", cache, overview)
