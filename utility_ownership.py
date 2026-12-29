"""Historical owner labels for transmission routes, without geometry or inferred station title."""

import json
from collections import defaultdict

ROOT = "https://services3.arcgis.com/0OPQIK59PJJqLK0A/arcgis/rest/services/electranslines_us_2018/FeatureServer/0/query"
DIGESTS = (
    "c965b928ba4dd6a652739cafb0ca04c2f43368c2dc41318f16bf6326355cbd0e",
    "175ea43c6910c0bc3ba96662e2592a793c54cbf8e2641dd54fcaa70770be1350",
    "56fafe267eab6186e2d2f63561006570b4170f803097a54d954b4fbde163d00a",
    "98ca413101a7b97f8b34e83863a58f765345aadc9f98606de8b49ff968dc5d9e",
    "320f706c269ee7c9c602d38f22da1553f95af7445f343351803b04c9a51e187f",
    "7988d3c5743b00b101e12fd7ff8f4d06a06a49dda16d64aa5dbb0a5fb9aaf1d1",
    "7a5ecb46267af57c70357c507a3b685bb602b0f325a36c74234a36e6b81583c9",
    "b4b37fa9fbaf2203c554e752daf39a2e600c9a93a8f11cbeb70823e905c5b8b2",
    "274a0900013c00e3cd4a1dc396f53926ce70fd9ac0530008a7a431ddf7278741",
    "b68c03921e2b3b1dcccdd5aec5692b4c2c4af6ef54d4e9d4521ce6c15b4d0fab",
    "8d525e67ff64775aae4dee58f328fb06017e5d343a0f76f8e468b15e6471641d",
    "c7e281403b8a780bff7add7e77b8e803b58b7de878bc5ffd961a71dd02a103ce",
    "931fac6fc0e08775b70460a722c7353be369daddfe92dc170284692bb4e93afd",
    "569b40453fdf05739c6afca2c30290e1cc6e57318e5119ad2d001760e9ae4fe2",
    "2b557492dc6456198322a996a45dd5b91a793e44bab19122868ce5c52fd058a8",
    "d6176fda5939772acee1f0e440ccd477d6a86c13d1bf1403749073809d916ed0",
    "5cb22c8a3f54bba6247b5437f787f9fdfc89b7444fe7f4c86f32d7159377ba96",
    "b5607751f5e100613e354911ecc55ae56fc45090b0410cfbf4ed9ee47be38695",
    "2dd04c4a09c95d15e1dde2345aecfa12eb769c5b35d5e5ddb0233ccf80e12eef",
    "b20037a4acd5fe6f9aeff34347156c2bf7167c950e99c74f1c47d0a64c323301",
    "fc2d7e58b0032db0b7caaaed60cdef004603c5398c8026e7fa07aebd333cf820",
    "c39ef520d5bdbef28f5a26b44fa9f5136bf979f4a130902a4679a3b15670efe3",
    "77657c51c31588efd227e796c48b9587423efc4c2c1d51f442ec9a935eef8c3e",
    "260c36c07698a34edaf85ff38812439f84a5d37eed96931321bdfdceb631b2d7",
    "4bbf06dd579eb15c740c0aa70aa94b700e9e1c6c22d31d3163c1c9af327a5a19",
    "6449c8898debbe14bca24f25015cb1c2fb7172a83375cf0e1ae66c51046a7c7e",
    "ec061f0ed2702f1926a250c14d56a2ea77de9396114a964042405ca361a7b565",
    "5c1d78e8e743517acad4ef9035792469d71f0b6564eba86d611dd1b78da3348c",
    "c77aada136fa3e5d7bebe8536131e051e7c41b3e7d9102ed9811bc505c925c3b",
    "44e73c8c473d5c9571779c89986d4036170e58f8f268988b0630736231b548a1",
    "6ca2bc7ead29177d74767b51207992fa3be5c9740f3fc8b61a5a12d6c421b73e",
    "d203c12b64062c9f6fc13b1fbf0533ed9a8fd740b40297fb3f66a61a636154a2",
    "cb208dbe63bad5e4ace5a87929276b090e4cfee81abb26a9715460e73dcb9d39",
    "985002b68f5b62fc8c49cbec57e9628e894b5ce6837f10767d53cb4fbc2b41a3",
    "e16f35198c8711326965593e4421aff7a1afa07bd6677d35a2a402c3300434af",
    "b70784a8556a6e90d111250ad4f2b6d3b02e0c4b25b20a2cab611e81284357e6",
    "dbf3cab9cf5efe5de150d3f706fb8409c47cce41b7b7cb3c53fd5fc331b75c6c",
    "d4cdeb1de7cecffec16960ffc1b48d884a6faea56951d35b4545515eec2cc154",
)
SOURCES = {
    f"ownership-{offset}.json": (
        ROOT + "?where=1%3D1&outFields=FID,OWNER,SUB_1,SUB_2,VOLTAGE,STATUS"
        f"&returnGeometry=false&orderByFields=FID&resultOffset={offset}&resultRecordCount=2000&f=json",
        digest,
    )
    for offset, digest in zip(range(0, 74553, 2000), DIGESTS, strict=True)
}


def associations(directory):
    ids = defaultdict(set)
    for p in directory.values():
        ids[p["name"].strip().upper()].add(p["id"])
    aliases = {
        "PG&E": 14328,
        "PACIFIC GAS & ELECTRIC COMPANY": 14328,
        "SCE": 17609,
        "IDAHO POWER COMPANY": 9191,
        "SMUD": 16534,
        "PUBLIC SERVICE COMPANY OF COLORADO": 15466,
        "PUGET SOUND ENERGY": 15500,
    }
    for name, uid in aliases.items():
        if any(p["id"] == uid for p in directory.values()):
            ids[name].add(uid)
    return {
        name: next(iter(values))
        for name, values in ids.items()
        if len(values) == 1 and name and name != "NOT AVAILABLE"
    }


def attach(cache, directory, filings):
    owners = associations(directory)
    for i, filename in enumerate(SOURCES):
        features = json.loads((cache / filename).read_bytes())["features"]
        rows = [f["attributes"] for f in features]
        if [r["FID"] for r in rows] != list(range(i * 2000 + 1, min(i * 2000 + 2001, 74554))):
            raise ValueError("Review transmission archive")
        for r in rows:
            uid = owners.get(r["OWNER"])
            if not uid or r["STATUS"] in {"PROPOSED", "UNDER CONST", "INACTIVE"}:
                continue
            kv = r["VOLTAGE"]
            filings.setdefault(uid, {}).setdefault("archive", []).append(
                [
                    r["FID"],
                    r["OWNER"],
                    r["SUB_1"],
                    r["SUB_2"],
                    kv if isinstance(kv, (int, float)) and kv > 0 else None,
                ]
            )
