"""Public boundary sources and reviewed provider matches. See UTILITIES.md."""

import gzip
import json
from collections import defaultdict

import shapely as sh

import publishers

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
        1184: 3029, 1330: 14127, 1180: 6210, 1190: 5518, 1220: 8214, 1226: 13143,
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
        38: 59505, 111: 20021, 12: 2964, 39: 8447, 66: 12840, 72: 13756,
        75: 14599,
    },
    "ut": {
        1: 11135, 2: 9163, 3: 2220, 4: 12928, 5: 10063, 6: 2010,
        7: 10879, 9: 13388, 10: 6154, 11: 14198, 12: 13037, 13: 17844,
        14: 14022, 15: 11588, 16: 8714, 17: 12797, 18: 1434, 19: 14443,
        20: 40433, 21: 16648, 22: 2215, 23: 66058, 24: 15444, 26: 13137,
        27: 8366, 28: 14354, 30: 13073, 31: 12866, 34: 17732, 37: 17845,
        45: 17874, 46: 9128,
        29: 22814,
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
        106: 14724,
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
        6: 3828, 12: 24558, 39: 19432, 46: 3813, 50: 13604,
    },
    "vt": {
        1: 2548, 3: 18371, 5: 5915, 6: 8104, 7: 9144, 8: 9610,
        9: 9806, 11: 12989, 12: 13789, 13: 14261, 14: 27316, 15: 19791,
        16: 20151, 17: 7601,
        2: 11305, 4: 1299, 10: 11359,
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


# Small shorelines and municipal edges differ from generalized Census masks.
COVERAGE_FLOORS = {
    "14127-IA": 0.91,
    "2964-IN": 0.92,
    "13756-IN": 0.91,
    "3828-MI": 0.94,
    "24558-MI": 0.94,
    "3813-MI": 0.88,
}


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
            [sh.geometry.shape(counties[i]["geometry"]) for i in publishers.review_counties(key, p)]
        )
        if (
            key in areas
            or p["state"] != state.upper()
            or g.intersection(footprint).area < COVERAGE_FLOORS.get(key, 0.95) * g.area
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


# HIFLD Open, archived by the publisher on 2025-08-21. One national
# feature per utility identifier. Source year and boundaries can be older.
ARCHIVE = "https://services3.arcgis.com/OYP7N6mAJJCyH6hd/arcgis/rest/services/Electric_Retail_Service_Territories_HIFLD/FeatureServer/0/query"
DIGESTS = (
    "861645b3247d66eec2b96d0023f3327a5b099e1398a7ef0304bcd8fa354e57aa",
    "8dee30c8e1b5c63ed4ac35424ea1afe5deb84b5d5f68af5c5d3c23eb0b2a3285",
    "a1114e62f4a69ec43159f34a53691426e93d6991d163e2ec48389f728c46e49e",
    "3e85e197d57b574828062f34d0abd7d70f4b6b62eb96f84103e68cc537d16f58",
    "7b1cd81480d683f038a839b96aa1512700333e04ae40667cd3dc31c5b8a33889",
    "7b8f49933039eee07328e0e1ab6bf74cdb699fbf4e9b453370d5629404708d26",
    "10707d471e7de94a3966e097227100a437796a3afcee341311fe56c68de672d7",
    "cd6a478644f45423bf7d5bac41cf9e091db1c88a44e0b0e1e8f6aa590e83998f",
    "9ac6ccb61718ac4d710ce7343281e077bed4e315228320f23cdb625cfb675112",
    "b83d4e34d080e08b178b8d346a42f44b6aeab55ce076512a070d1551938509ea",
    "b654a4941009aa4a027a1fe8fa74797dda95bf9ea0cbacab1e29ad093c2b08cf",
    "442aa98e4594db21400ef3aa10297a0067e9dd3994540197f41d49b5d6c42af9",
    "f4f3d459c2081cbf8c8c836f1c47c27153d4aeea3f88602fab1d9f19a76a1270",
    "3258313d757007d4e1281c751ebdcb3519682a6696b37572d2751013ab52a0f9",
    "61382377f7db445c5069b7c91f47fb550319a69b1321a21cd1f9cd874008695a",
    "b8a16b7f78c39728bf30e6b712512b98ee921c63f6ab2b3630925a8d54ac61da",
    "663a190d530c49538ae076414d5b01d94c908296fb73a684e10843d67575be7b",
    "32ec939d79ed8a3c3fb8c9618e74ac0dc10ceecd9d19cce779a51ef15c24a44b",
    "2889d7e08738a5fdc278456b39fb3ebdb537c57c5618490c299b4bda0e3c5674",
    "8c994d0865e0375c0e52f7754be475306fc28bc7eaea6578634ef31d141bcfd0",
    "de68fa167a1df28cc91ebd3f0f4ac858db1349760af3be5a0af5495b3c1bce50",
    "3842897dcc9aad0c50a9569c0451aac7cbc0722e81e50511f83da847e7da700d",
    "a6629fbc6b89ad0c49ce113c74907f20f5d47966c38710972014693ba444079f",
    "47d655bc55c70f9a66a394d40a2036728fe627a9d158d7046bbb93fefd50c960",
    "271ce28941f53d60224f27962a39fd235fd50f8e6d56608765f76798afda945e",
    "a38a7f23b1a944a6a94695b0ae0175860f70fa56398f5cb8c86deb0dc472752b",
    "7f86beaebec1ed41fac0950a9f667ea5d50416811b92ecf47f43801e487566e5",
    "d0f97665f87221bfb5e1f74233e66450fdc592719b7eac19d3952925e35a0ba0",
    "f8a7116f652a85717093c958cfc710cfdea0b10063c9992a8ceb895bee67d6ce",
    "6d357f5398664c9871366bf65181ba2327a1f31726c338ad849837aad5a8021b",
    "c598e1c488dd2a7b12f832639588b64938fb14f83a33d4ed84834134928f4e7e",
    "84125eaabc610d6dcab9ed1cadb4b06c1f5d10e0bc6fc1c8ed9e86d039d9d850",
    "afe5f9fc8081a1a892a0c0cce520b87628d9622f487c5a5754d1798cfee4155d",
    "a89c7364f326bda4096568de31ad156f944908d161cd69d9db73c805f5173198",
    "1c1441b946097160b0aaaaf5e5ee0c234fa822bf4c333c9e6a25cd1a4c5282a0",
    "1b206890bf11ba8e390f295f997ad1e26e87879868903ccbefb804ae6645101c",
    "f354bf66c0d2b75e7211cd1c38bde668f2f878bcfe77e2ec3b1abdc7367426be",
    "d259fb1bd23b8741c7dd24f813119b02b739a01b9b32c7e17bbd8547ef51dcf6",
    "19045947ebc6e0c5438774c5d79883deedc7eb58c8acfd32aff57ea315b12224",
    "c5122823bef6b183009cc265f2a134a56156cd45a1ead36bd64d682edaa97f31",
    "16833fb802ab72c3e2985c95cf58a04a11eb3f420af4f0732e9c7ddcda5c6ea4",
    "ad9b296909ec827e5fbec7be16c7fe891d7d4c7e88d5f5c667cee708201880ee",
    "ac73c12a1e034f53677d4a092c323685ccc420c73e0a87d3b8ba02d7e3ab5371",
    "fdb61b9337e79ff4c7a2cde51f25bb98ecfe063837e3d7800ae4b8ce117b54c4",
    "6091572cfe09e95893f4e1ce5123375a0ad37e89354b3563825c662d86939054",
    "037fdb05d83a684429f98c9cd0f83bcf2e839174795b867fb2f1b830f9dbdca8",
    "b7bb673a143b4f6008cdae16c6564313867a35c9a43e7a272865dc44fda640ce",
    "cb75ffeedb44d291079504feabb0584e3844b09f06297dfae1cedd9db96b7433",
    "5b5fbb1955784cf964a17ce5739f7c8f721b97a0c44d718869667b4be60f1bdf",
    "e0d65c1261ee448baac993e117523333a61dec6960b1ba3d2bc3b814aa222ac1",
    "75bb319c53531c42a50e2ebdcc58e34845e4d0d01162c9cfe7ed269707bcc8a4",
    "4821372926c7d912cf7628f0a59211ca74593786cfc1575158e04fa2d48ca23e",
    "db429aa6206d19d24efbc4ce8fe734aaa7c7ccc013004e0031ce524fcb7f3118",
    "f73c67f584f058c56025171f840d0f8b60a4bc3415d41379d8571d2563bdc55f",
    "56f0eb61f21531300e482b7202d646c5a1a596bec0a67dd4edcb8d4faec3296b",
    "a9cba5b8a008b21666f5c7a8f2e7e8e4edcd6ae322d459d0525c78d08dfd488f",
    "0e5a8f2778adf0db3aac5f078ad6d441b26e450ea3ff300ac07826f3ece03d6c",
    "878d5179f9544c12e76e486ff4527bd7f0ee2d0741322ec9c24d71257d0cdba3",
    "c6796a66da3b3db41349c37ac9255ffb9cce27cd1d08f8c9964549507534e67d",
    "5ecf777f9dd886690d03e3f96ab3fd3a552cd06ebdf83af341cfacc915bd13fd",
    "939e1bd851fcb3823c2139a7b0e2fa49fc603b2328c61c6f8d42050e54156b61",
    "d3ae40085a783682e4b403434bd748ebe4894a43ec7bac2b5281e71f7e2d0433",
    "81f488f5d508541d0a011f9e8a1e0fb15c6a63c78717a614d902001280f15907",
    "d093ade222b52396aad8a1620362fe742eb81bbe93119a48b25fcbb33821d2f7",
    "a2bbe2d8f4fce2f4307ff53b6c282717beb8d4cf7c7d00a185ca630f941c429d",
    "6797e8343167b4d1137314aac7f23d8a700d1fdf676356b1b4648747eef1e0fa",
    "7e7d94c3f4abb5fa06f6b88a42e10668ff063f1be8c223e1bb54aad37323b254",
    "6217fdad03f7009893226d5b9d62a6447a4609290cd9845df0e51243cbff9a8b",
    "4e26953148aedead36acaacdb8f6f98ced16060a85e58b693aa89f60cd537a38",
    "bab76480e4b75650eb90cee684d3e0bfcd7e1c4c95f8210763578789dd665c4f",
    "ad16fdadc92b72ce677c9305f6e95ae13d76340d894a581180f5dd4c5076185c",
    "a613a325fcb4448f095448de131f412ffa7868bd1bc67e8e0eca713ac09eacd2",
    "e4e431d45fc9f34d5f5435b0dd8cd88233ebf0da4b0c875c8b9ce641c7adad68",
    "557ec90f8d85518a4ae9ef650300360085951d64af989c83036657c997ee80c1",
)
ARCHIVE_FILES = {
    f"ornl-{first}.geojson": (
        ARCHIVE + f"?where=OBJECTID%20BETWEEN%20{first}%20AND%20{min(2931, first + 39)}"
        "&outFields=OBJECTID,ID,NAME,YEAR&orderByFields=OBJECTID&outSR=4326&geometryPrecision=5&f=geojson",
        digest,
    )
    for first, digest in zip(range(1, 2932, 40), DIGESTS, strict=True)
}
FILES.update(ARCHIVE_FILES)


def historical(cache):
    seen = set()
    for i, file in enumerate(ARCHIVE_FILES):
        doc = json.loads((cache / file).read_bytes())
        rows = doc["features"]
        if doc.get("exceededTransferLimit") or [r["properties"]["OBJECTID"] for r in rows] != list(
            range(i * 40 + 1, min(2932, i * 40 + 41))
        ):
            raise ValueError("Incomplete national archive")
        for row in rows:
            info = row["properties"]
            uid = info["ID"]
            if uid in seen:
                raise ValueError("Duplicate archived ID")
            seen.add(uid)
            if uid.isdigit() and info["YEAR"] == "2022" and row["geometry"]:
                yield int(uid), info["NAME"], row["geometry"]


def reduced(shape, tolerance, limit):
    for exponent in range(4):
        candidate = shape.simplify(tolerance / 4**exponent, preserve_topology=True)
        if (
            candidate.is_valid
            and not candidate.is_empty
            and abs(candidate.area - shape.area) <= shape.area * limit
        ):
            return candidate
    return shape


def within_state(shape, mask):
    if shape.is_empty or shape.geom_type not in ("Polygon", "MultiPolygon"):
        return None
    if not shape.is_valid:
        shape = polygonal(sh.make_valid(shape, method="structure", keep_collapsed=False))
    g = polygonal(sh.intersection(shape, mask))
    if (
        g.is_empty
        or g.area < 1e-9
        or not g.is_valid
        or g.geom_type not in ("Polygon", "MultiPolygon")
    ):
        return None
    return g


# Twelve profiles have only legacy or missing county names. Use Census
# internal place points as a sanity check, never as franchise polygons.
ALASKA_PLACES = {
    1747: "0207620",
    3421: "0213550",
    3465: "0214110",
    4329: "0228740",
    5721: "0222140",
    12385: "0248870",
    14856: "0260310",
    18480: "0275380",
    18541: "0276260",
    21015: "0286380",
    29297: "0259650",
    40215: "0217410",
}
FILES["ak-places.txt"] = (
    "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_02.txt",
    "29de08af78f918d08cf679db96cb8a92ef2168460d9c0e5e805b7e95e43c2572",
)

CITY_CHECKS = {
    "13418-TX": (-98.125, 29.703),
    "2442-TX": (-96.37, 30.67),
    "3029-IA": (-93.4786, 41.5103),
    "14127-IA": (-95.9187, 41.2883),
    "14724-KY": (-87.5153, 36.9523),
    "59505-IN": (-85.5741, 40.8321),
    "20021-IN": (-86.4957, 41.4551),
    "20639-MN": (-95.9686, 47.2437),
    "13488-MN": (-94.4772, 44.3150),
    "3522-AK": (-149.90, 61.218),
    "19547-HI": (-157.86, 21.31),
    "15270-DC": (-77.03, 38.90),
    "44372-TX": (-96.8, 32.78),
    "14328-CA": (-122.418, 37.77),
    "7140-GA": (-84.39, 33.75),
    "4226-NY": (-73.97, 40.77),
}


def place_references(cache, directory):
    lines = (cache / "ak-places.txt").read_text(encoding="latin-1").splitlines()
    places = {
        row[1]: [row[3], float(row[11]), float(row[10])]
        for row in (line.split("\t") for line in lines[1:])
    }
    for uid, code in ALASKA_PLACES.items():
        p = directory[f"{uid}-AK"]
        if p["counties"] or not p.get("legacyAreas"):
            raise ValueError("Review current Alaska geographies")
        p["referencePlace"] = places[code]


FILES.update(publishers.FILES)


def national(cache, directory, counties):
    place_references(cache, directory)
    # Only supplement uncovered profiles, using the reported numeric utility
    # ID and a state intersection. The state mask does not assign ownership.
    pending = defaultdict(list)
    outlines = defaultdict(dict)
    for key, p in directory.items():
        if p.get("territory"):
            outlines[p["state"].lower()][key] = p["territory"]
        elif not p.get("territoryFile"):
            pending[p["id"]].append(key)
    for st in sorted({p["territoryFile"] for p in directory.values() if p.get("territoryFile")}):
        doc = json.loads(
            gzip.decompress((cache.parent / f"utility-areas-{st}.json.gz").read_bytes())
        )
        outlines[st].update(doc["areas"])
    shapes = {k: sh.geometry.shape(c["geometry"]) for k, c in counties.items()}
    masks = {
        st: sh.union_all([shapes[k] for k, c in counties.items() if c["state"] == st])
        for st in {p["state"] for p in directory.values()}
    }
    publishers.attach(cache, directory, shapes, masks, outlines, reduced, within_state)
    for uid, name, raw in historical(cache):
        if uid not in pending:
            continue
        shape = sh.geometry.shape(raw)
        for key in pending[uid]:
            p = directory[key]
            if p.get("territoryFile"):
                continue
            state = p["state"]
            clipped = within_state(shape, masks[state])
            if clipped is None:
                continue
            if p["counties"]:
                footprint = sh.union_all([shapes[k] for k in p["counties"]])
                if clipped.intersection(footprint).area < clipped.area * 0.95:
                    continue
            elif (
                state != "AK"
                or not p.get("referencePlace")
                or clipped.area > 1
                or not clipped.covers(sh.Point(*p["referencePlace"][1:]))
            ):
                # Reject an entire former census area assigned to a village.
                continue
            st = state.lower()
            outlines[st][key] = sh.geometry.mapping(reduced(clipped, 0.00032, 0.01))
            p.update(territoryFile=st, archiveName=name)
    overview = {}
    for st, areas in sorted(outlines.items()):
        write_areas(st, cache, areas)
        for key, raw in areas.items():
            g = sh.geometry.shape(raw)
            overview[key] = sh.geometry.mapping(reduced(g, 0.012, 0.08))
    for key, coords in CITY_CHECKS.items():
        if not sh.geometry.shape(outlines[key[-2:].lower()][key]).covers(sh.Point(*coords)):
            raise ValueError(f"Review national point check {key}")
    if len(outlines) != 51:
        raise ValueError("Incomplete national coverage")
    write_areas("us", cache, overview)
