"""Pinned publisher queries and reviewed EIA utility associations.

Keys are the minimum publisher object ID per trimmed provider name within a
layer, scoped to the exact query digests. Values are EIA utility numbers.
Review associations again before changing any digest. No fuzzy matching.
"""

# Provider field, ID field, ordered pages of (URL, count, SHA-256).
LAYERS = {
    "ak1": (
        "UtilityName",
        "OBJECTID",
        [
            (
                "https://maps.commerce.alaska.gov/server/rest/services/Services/CDO_Utilities/MapServer/90/query?where=1%3D1&outFields=OBJECTID,UtilityName,CertificateNumber&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                215,
                "bb7b637b4535969d08e4f4aabd9445d5f7f667be2c414f5b97e0646395464f07",
            )
        ],
    ),
    "al": (
        "COMPANY",
        "OBJECTID",
        [
            (
                "https://services.arcgis.com/Kvc1KGG2eBTfhvMZ/arcgis/rest/services/Alabama_Power_Service_Territories/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,COMPANY&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                1,
                "3dc876062b983d156c3667a027ff58ad5400477e25b0f8576e1a0a440d51c408",
            )
        ],
    ),
    "ar": (
        "name",
        "objectid",
        [
            (
                "https://gis.arkansas.gov/arcgis/rest/services/FEATURESERVICES/Utilities/FeatureServer/12/query?where=1%3D1&outFields=objectid,name&orderByFields=objectid&outSR=4326&geometryPrecision=6&f=geojson",
                31,
                "040721f67c4377af7332054e7f6893c27b1d12dd7bd13bda4cb3fa170e7bf29e",
            )
        ],
    ),
    "az": (
        "CompanyName",
        "OBJECTID",
        [
            (
                "https://services5.arcgis.com/jndQRfmJYjnGvNge/arcgis/rest/services/Arizona_Electric_Providers/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,CompanyName&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                21,
                "438a86b49ae62319661d9754e2b9581c7a8ce9a65566dece1d6121b7dfbd4439",
            )
        ],
    ),
    "ca": (
        "Utility",
        "OBJECTID",
        [
            (
                "https://services3.arcgis.com/bWPjFyq029ChCGur/arcgis/rest/services/ElectricLoadServingEntities_IOU_POU/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,Utility&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                54,
                "e3f1f574bb56e4c2a62dd30a4ee286e75c0e6dbe257d190768fa5425876df4ee",
            )
        ],
    ),
    "ca1": (
        "Utility",
        "OBJECTID",
        [
            (
                "https://services3.arcgis.com/bWPjFyq029ChCGur/ArcGIS/rest/services/ElectricLoadServingEntities_Other/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,Utility&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                32,
                "0d53f88b3aaa171a02fa2880e1fcee267e3a30fe830b2778a9fc190b17d4860e",
            )
        ],
    ),
    "fl": (
        "AREA",
        "OBJECTID",
        [
            (
                "https://services5.arcgis.com/f7J4ePOzec1fGUxQ/arcgis/rest/services/OUC_Service_Boundaries/FeatureServer/2/query?where=1%3D1&outFields=OBJECTID,AREA&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                7,
                "7b1b2d78b00cfeedfe1643ea36f13fa7e838ce4d1eb3c7e67316a553d6279336",
            )
        ],
    ),
    "ga": (
        "Id",
        "FID",
        [
            (
                "https://services3.arcgis.com/hMAx8ICMET6TGbuB/arcgis/rest/services/BRMEMC_Service_Territory/FeatureServer/0/query?where=1%3D1&outFields=FID,Id&orderByFields=FID&outSR=4326&geometryPrecision=6&f=geojson",
                1,
                "0db118235098704d17be566268f0ec88b9bc0d782e83b51746425f1ceb2173e4",
            )
        ],
    ),
    "id1": (
        "Name",
        "OBJECTID",
        [
            (
                "https://services6.arcgis.com/uYwdclOm9zYuuxho/arcgis/rest/services/Electricity_Providers_Symbolized/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,Name,Source&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                28,
                "6b80722326aec43df66d004998ad320f0b4c1623a2b958df0063611866520635",
            )
        ],
    ),
    "ks1": (
        "Company_Na",
        "FID",
        [
            (
                "https://services1.arcgis.com/q2CglofYX6ACNEeu/arcgis/rest/services/2025_Electric/FeatureServer/0/query?where=1%3D1&outFields=FID,Company_Na,MUN_NAME&orderByFields=FID&outSR=4326&geometryPrecision=6&f=geojson",
                522,
                "bbf9725bbbbf731204e9f9a020705cbde0213cba781d30089a0916aca1300b44",
            )
        ],
    ),
    "ma1": (
        "ELEC",
        "OBJECTID",
        [
            (
                "https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/ElectricityProviders/MapServer/0/query?where=1%3D1&outFields=OBJECTID,ELEC&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                351,
                "5433d7d6872ec4900b73c65b3271968930dd85b4fbaedf33edecd763198e588e",
            )
        ],
    ),
    "me": (
        "UTIL_NAME",
        "OBJECTID_1",
        [
            (
                "https://services1.arcgis.com/RbMX0mRVOFNTdLzd/arcgis/rest/services/2020_Electric_Service_Area_web/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID_1,UTIL_NAME&orderByFields=OBJECTID_1&outSR=4326&geometryPrecision=6&f=geojson",
                34,
                "1d9e69cc5c02d5e61611cadcdf823bdb8ca5a5637512c923ea357a928ddc6098",
            )
        ],
    ),
    "ms1": (
        "UTILITY_NA",
        "OBJECTID",
        [
            (
                "https://services2.arcgis.com/tONuKShmVp7yWQJL/arcgis/rest/services/PSC_CurrentCAs/FeatureServer/4/query?where=1%3D1&outFields=OBJECTID,UTILITY_NA,LEGEND_LABEL,CREDITUTIL&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson&resultOffset=0&resultRecordCount=1000",
                1000,
                "074421c581c936c8670f775f53858e459e31df93f22d28baf3f4cd8277a253ff",
            ),
            (
                "https://services2.arcgis.com/tONuKShmVp7yWQJL/arcgis/rest/services/PSC_CurrentCAs/FeatureServer/4/query?where=1%3D1&outFields=OBJECTID,UTILITY_NA,LEGEND_LABEL,CREDITUTIL&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson&resultOffset=1000&resultRecordCount=1000",
                82,
                "43062123f835ac9fde7747c0524f22ee1cf325cd9970aceecf97e8086b624719",
            ),
        ],
    ),
    "nm": (
        "CoOp",
        "OBJECTID",
        [
            (
                "https://gis.doit.nm.gov/nmgis/rest/services/AdministrativeBoundaries/Electric_Coop_Boundaries/MapServer/0/query?where=1%3D1&outFields=OBJECTID,CoOp&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                19,
                "676b5c3ab90c57658e9ff0a04a50040823967f0d776970b4c5f6019b4a95a227",
            )
        ],
    ),
    "oh1": (
        "COMPANY_NAME",
        "OBJECTID",
        [
            (
                "https://tims.dot.state.oh.us/ags/rest/services/Boundaries/PUCO_Electric_Service_Areas/MapServer/0/query?where=1%3D1&outFields=OBJECTID,COMPANY_NAME,COMPANY_TYPE&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                606,
                "86bb1416669540752396cbbe5c8088f563c5bbe40da4350e0b3ed2e5c2c1d246",
            )
        ],
    ),
    "ok": (
        "Name",
        "OBJECTID",
        [
            (
                "https://services5.arcgis.com/PISlxoWAmHXO5Sp2/arcgis/rest/services/OzarksElectric_Territory/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,Name&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                1,
                "ea9cdec8dc0b623feb459712049d4324a4b7c0925c0f22caa74777560a6dc6c7",
            )
        ],
    ),
    "or": (
        "NAME",
        "FID",
        [
            (
                "https://services.arcgis.com/uUvqNMGPm7axC2dD/arcgis/rest/services/OregonElectric_Utilities_WGS_1984_6_26_2023/FeatureServer/0/query?where=1%3D1&outFields=FID,NAME&orderByFields=FID&outSR=4326&geometryPrecision=6&f=geojson",
                70,
                "6343b0d02978189184501d2ab0773a4533688d4f9f2143027b719c2b09a8703f",
            )
        ],
    ),
    "tx1": (
        "NAME",
        "OBJECTID",
        [
            (
                "https://maps.nbutexas.com/arcgis/rest/services/AGO/Service_Boundaries/MapServer/2/query?where=1%3D1&outFields=OBJECTID,NAME&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                1,
                "fa872a3d389d61169a4339a675c64ae2ea5af21d883e16f304e689258cd1eeee",
            )
        ],
    ),
    "tx2": (
        "SERVICE",
        "OBJECTID_1",
        [
            (
                "https://maps.bryantx.gov/server/rest/services/Service_Territory/BTU_Service_Territory/MapServer/3/query?where=1%3D1&outFields=OBJECTID_1,SERVICE&orderByFields=OBJECTID_1&outSR=4326&geometryPrecision=6&f=geojson",
                1,
                "3116cacee2e910c30b63f613a120c9fe63777a9996f765bfeda5f0e270e03723",
            )
        ],
    ),
    "wa": (
        "name",
        "objectid_1",
        [
            (
                "https://services2.arcgis.com/lXwA5ckdH5etcXUm/arcgis/rest/services/UTC_Regulated_Electric_Service_Areas/FeatureServer/2/query?where=1%3D1&outFields=objectid_1,name&orderByFields=objectid_1&outSR=4326&geometryPrecision=6&f=geojson",
                3,
                "0a9dc2571db6e3b486a58775accb972c26c30f2604953fc43cfd373d18790441",
            )
        ],
    ),
    "wi0": (
        "UTIL_LAB",
        "OBJECTID",
        [
            (
                "https://services3.arcgis.com/MD5qUVyAWtAyL43E/arcgis/rest/services/ServiceTerritories_Electric/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,UTIL_LAB&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                81,
                "b5524154ad55470d2722235c2238161f798a39b983e147077dfb6f699b8deadd",
            )
        ],
    ),
    "wi1": (
        "UTIL_LAB",
        "OBJECTID",
        [
            (
                "https://services3.arcgis.com/MD5qUVyAWtAyL43E/arcgis/rest/services/ServiceTerritories_Electric/FeatureServer/1/query?where=1%3D1&outFields=OBJECTID,UTIL_LAB&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                12,
                "6cbbc78840f76495fe9c0a8cf0c1664ab5ba640de388355c97b51acb00e59c58",
            )
        ],
    ),
    "wi2": (
        "UTIL_LAB",
        "OBJECTID",
        [
            (
                "https://services3.arcgis.com/MD5qUVyAWtAyL43E/arcgis/rest/services/ServiceTerritories_Electric/FeatureServer/2/query?where=1%3D1&outFields=OBJECTID,UTIL_LAB&orderByFields=OBJECTID&outSR=4326&geometryPrecision=6&f=geojson",
                24,
                "97518473c3c1b4422f7e90b524baacd219e0cd42569cce32bed66168d3e6835d",
            )
        ],
    ),
}

# fmt: off
PROVIDERS = {
    "ak1": {
        1: 213, 31: 4959, 32: 3522, 35: 4329, 39: 7353, 40: 10433,
        42: 10451, 43: 11824, 47: 13201, 48: 29297, 65: 19558, 68: 12119,
        69: 13870, 72: 7833, 79: 56503, 84: 18474, 97: 17271, 100: 10210,
        104: 16955, 108: 21015, 159: 13642, 168: 40215, 186: 221, 254: 14856,
        259: 1276, 264: 19277, 287: 18963, 327: 26616, 350: 6915, 353: 9188,
        354: 9832, 365: 56256, 367: 24486, 369: 3421, 377: 13211, 378: 57351,
        379: 26317, 402: 9000, 405: 878, 415: 17898, 416: 13477, 418: 56739,
        419: 12485, 423: 19267, 435: 10716, 439: 14234, 506: 18541, 511: 3465,
        512: 9416, 533: 10491, 552: 20535, 556: 192, 653: 18480, 680: 14832,
        681: 10455, 683: 14633, 694: 9192, 716: 5721, 799: 9897, 800: 40548,
        802: 1747, 803: 19454,
    },
    "al": {
        1: 195,
    },
    "ar": {
        1: 3093, 2: 817, 3: 14216, 4: 4280, 6: 20382, 7: 17671,
        8: 6206, 9: 2678, 10: 12681, 11: 3712, 12: 14446, 14: 1581,
        16: 15811, 17: 925, 18: 17540, 19: 9879, 21: 14238, 22: 5860,
        23: 14289, 24: 14864, 25: 13676, 26: 14063, 27: 4509, 28: 6342,
        29: 814, 30: 20963,
    },
    "az": {
        1: 803, 2: 12351, 3: 56535, 4: 21538, 5: 40165, 6: 6957,
        7: 4071, 8: 18280, 9: 5438, 10: 12919, 11: 19728, 12: 24211,
        13: 16572, 14: 13318, 15: 176, 16: 30518, 17: 7456, 18: 19189,
        20: 13314, 24: 16538, 25: 20618,
    },
    "ca": {
        1: 14354, 5: 16609, 6: 17612, 7: 1702, 8: 9216, 9: 60502,
        10: 58126, 11: 62779, 12: 16088, 13: 56224, 15: 10724, 16: 207,
        17: 15783, 18: 4003, 19: 55787, 20: 11148, 21: 60715, 22: 12745,
        24: 8348, 25: 16295, 26: 14534, 27: 19281, 28: 14401, 29: 19131,
        30: 16655, 31: 11208, 32: 13149, 33: 16534, 35: 12312, 38: 1050,
        39: 4390, 40: 1192, 41: 590, 42: 11124, 43: 19397, 44: 7677,
        45: 19798, 46: 2507, 47: 7294, 48: 17896, 49: 55962, 50: 66062,
        51: 66052, 55: 17609, 56: 14328, 57: 19229, 58: 57483,
    },
    "ca1": {
        3: 58123, 4: 18260, 5: 15308, 6: 19840, 7: 694,
    },
    "fl": {
        2: 14610,
    },
    "ga": {
        1: 1891,
    },
    "id1": {
        23: 9191, 40: 9187, 41: 10454, 42: 11211, 49: 6169,
    },
    "ks1": {
        1: 60839, 3: 20315, 4: 10005, 6: 20510, 8: 20813, 9: 18962,
        11: 5860, 12: 18316, 13: 22500, 16: 296, 18: 2961, 19: 12242,
        20: 14276, 23: 16854, 24: 911, 31: 9011, 32: 408, 37: 19160,
        40: 3892, 44: 701, 45: 3454, 50: 10351, 53: 12524, 57: 23826,
        59: 2641, 61: 8629, 63: 13570, 71: 6431, 75: 4704, 86: 20476,
        89: 8781, 93: 13799, 97: 13029, 98: 6941, 99: 5334, 101: 13095,
        103: 6949, 104: 11206, 105: 764, 107: 385, 108: 6931, 123: 989,
        125: 2354, 128: 16518, 130: 13386, 132: 16267, 136: 12896, 137: 8497,
        142: 1033, 145: 1512, 147: 16922, 149: 13819, 150: 13948, 152: 16135,
        157: 17872, 158: 18959, 159: 13380, 160: 20141, 165: 20192, 168: 5839,
        175: 11572, 182: 3294, 184: 27545, 189: 20189, 193: 8871, 202: 11207,
        208: 8770, 213: 10019, 215: 3191, 221: 7287, 224: 1525, 225: 14214,
        228: 18137, 231: 3913, 232: 3710, 233: 7374, 239: 8599, 242: 7269,
        248: 10000, 249: 9996, 252: 20069, 254: 17894, 264: 21533, 267: 11306,
        274: 11299, 275: 11017, 281: 6019, 283: 3366, 284: 16988, 286: 5919,
        288: 16440, 300: 1148, 306: 16834, 307: 2547, 325: 8490, 327: 10728,
        328: 40208, 329: 14229, 330: 14199, 334: 15201, 339: 11040, 343: 14203,
        344: 10559, 347: 8703, 350: 5154, 353: 12208, 368: 5802, 369: 11658,
        372: 6965, 391: 2551, 393: 10713, 394: 18086, 405: 26894, 407: 1726,
        410: 9732, 411: 15336, 418: 17879, 423: 9418, 426: 10628, 429: 16920,
        430: 15073, 431: 17924, 432: 12909, 433: 10533, 434: 2270, 438: 8279,
        439: 13035, 443: 3535, 445: 5795, 446: 18945, 454: 16876, 455: 3355,
        457: 15321, 458: 19820, 465: 998, 466: 10321, 471: 7631, 473: 9776,
        474: 12838, 476: 5957, 482: 832, 484: 7257, 488: 6762, 494: 2774,
        509: 9463,
    },
    "ma1": {
        1: 11804, 2: 12473, 4: 54913, 15: 18488, 25: 13679, 28: 11586,
        39: 13206, 111: 8797, 118: 20481, 119: 13839, 121: 3477, 123: 8796,
        130: 16438, 140: 2144, 145: 17560, 148: 20310, 151: 17127, 153: 14585,
        163: 8774, 171: 18087, 174: 4147, 175: 1523, 179: 3447, 191: 8715,
        199: 15748, 212: 20326, 213: 8973, 239: 11085, 245: 5480, 247: 15371,
        250: 11624, 275: 14605, 279: 6374, 281: 12477, 298: 7130, 300: 16377,
        302: 7723, 308: 12296, 313: 7715, 321: 902, 328: 9442, 337: 19979,
        350: 2086, 351: 18546,
    },
    "me": {
        1: 3266, 19: 5609, 20: 8883, 22: 10144, 23: 11477, 25: 19702,
        26: 1179, 28: 1179, 33: 8780, 34: 11844,
    },
    "ms1": {
        6408: 276, 6412: 15334, 6419: 19273, 6420: 19007, 6432: 8748, 6435: 18943,
        6436: 15211, 6444: 40302, 6450: 4068, 6451: 13412, 6455: 18006, 6456: 55,
        6457: 18951, 6463: 13227, 6470: 571, 6471: 14078, 6476: 40303, 6481: 6641,
        6491: 17252, 6509: 12686, 6516: 10447, 6533: 14563, 6535: 17647, 6537: 3702,
        6538: 3839, 6556: 18447, 6560: 5175, 6565: 3841, 6578: 17683, 6601: 2849,
        6602: 5578, 6625: 14947, 6639: 22815, 6648: 21114, 6683: 11519, 6733: 18961,
        6751: 7651, 6816: 13735, 6875: 21095, 6965: 11247, 6974: 20394, 7004: 12685,
        7010: 40302, 7018: 2974, 7228: 12685, 7231: 12685,
    },
    "nm": {
        20: 16057, 21: 14224, 22: 3287, 23: 10817, 24: 22690, 25: 3273,
        26: 6198, 27: 17715, 28: 12901, 29: 10378, 30: 17492, 31: 13318,
        32: 5438, 33: 23326, 34: 4071, 35: 13777, 36: 4265, 37: 9699,
        38: 17826,
    },
    "oh1": {
        1: 13998, 2: 4796, 3: 18997, 4: 2502, 5: 15054, 6: 13693,
        7: 8761, 8: 12377, 9: 6335, 12: 14006, 13: 18085, 14: 13704,
        16: 11200, 18: 8034, 19: 19176, 24: 10668, 31: 14599, 32: 3076,
        39: 6804, 42: 12990, 45: 118, 49: 36189, 65: 20150, 67: 3542,
        70: 2651, 84: 19501, 86: 4922, 99: 12515, 107: 11203, 219: 3755,
        280: 7891,
    },
    "ok": {
        1: 14289,
    },
    "or": {
        1: 4317, 2: 4743, 3: 20138, 4: 14354, 5: 4041, 6: 3240,
        7: 15248, 8: 10681, 9: 16555, 11: 1736, 12: 13788, 13: 28541,
        14: 14109, 15: 8830, 16: 4008, 17: 9191, 18: 12439, 19: 11589,
        20: 5327, 21: 18260, 22: 2955, 23: 3739, 24: 40437, 26: 40438,
        27: 12615, 28: 20385, 29: 4005, 31: 12789, 33: 17839, 34: 5354,
        35: 907, 36: 6022, 37: 3136, 38: 1176, 39: 65352, 40: 12187,
        43: 3264, 44: 8515, 45: 19325, 46: 18917, 48: 6582,
    },
    "tx1": {
        402: 13418,
    },
    "tx2": {
        1: 2442,
    },
    "wa": {
        1: 20169, 3: 14354, 4: 15500,
    },
    "wi0": {
        1: 6424, 2: 4627, 3: 15938, 4: 1278, 5: 12265, 6: 4369,
        7: 1866, 8: 2759, 9: 7665, 10: 13965, 11: 18249, 12: 18200,
        13: 11740, 14: 17011, 15: 3814, 16: 307, 17: 20862, 18: 13467,
        19: 20583, 20: 1776, 21: 19324, 22: 19114, 23: 1181, 24: 13448,
        25: 10243, 26: 15159, 27: 15385, 28: 17028, 29: 5834, 30: 3156,
        31: 20434, 32: 10525, 33: 15804, 34: 14451, 35: 9936, 36: 9124,
        37: 15978, 38: 4073, 39: 11125, 40: 3208, 41: 15312, 42: 13145,
        43: 20211, 44: 11895, 45: 20182, 46: 1765, 47: 13963, 48: 1997,
        49: 10605, 50: 13036, 51: 6274, 52: 6043, 53: 13438, 54: 1522,
        55: 792, 56: 5777, 57: 2273, 58: 4607, 59: 1585, 60: 8336,
        61: 12336, 62: 13466, 63: 20924, 64: 20844, 65: 19867, 66: 16680,
        67: 17811, 68: 17324, 69: 9690, 70: 10056, 71: 11571, 72: 765,
        73: 17130, 74: 12298, 75: 8212, 76: 13481, 77: 5551, 78: 20213,
        79: 18312, 80: 18181, 81: 16082,
    },
    "wi1": {
        1: 20860, 2: 4715, 3: 13697, 4: 13815, 5: 4247, 6: 15086,
        7: 18336, 8: 40036, 9: 20856, 10: 11479, 11: 13780, 12: 20847,
    },
    "wi2": {
        1: 1367, 2: 15356, 3: 1251, 4: 20153, 5: 18383, 6: 3498,
        7: 17868, 8: 5417, 9: 13964, 10: 15034, 11: 3701, 12: 3293,
        13: 5632, 14: 16060, 15: 8574, 16: 13936, 17: 19813, 18: 15983,
        19: 108, 20: 15344, 21: 16196, 22: 5574, 23: 16740, 24: 9922,
    },
}
# fmt: on
