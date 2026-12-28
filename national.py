"""Build a lightweight Lower 48 overview independently of detailed regional maps."""

import json
from urllib.parse import quote

from shapely.geometry import LineString, box

from prepare import CACHE, QUERY, URLS, ensure, feature, geography, inventory, osm_features, save


def build_overview(refresh=False):
    from eia import MARKETS

    CACHE.mkdir(exist_ok=True)
    for name in ("county.zip", "land.zip", "plants.xlsx", "terrain.zip"):
        ensure(name, URLS[name], refresh)
    states = {"FL", "AL", "GA", "SC", "OR", "WA", "ID"}
    for region in MARKETS:
        if region != "texas":
            states.update(json.loads((CACHE.parent / (region + ".json")).read_bytes())["states"])
    if len(states) != 49:
        raise ValueError("Expected 48 states and DC")
    frame = box(-125, 24, -66, 50)
    geo = geography((), frame)
    data = {k: geo[k] for k in ("borders", "land")}
    ids = set()
    lines = []
    dates = []
    for state in sorted(states):
        name = f"osm-{state}.json"
        legacy = f"miso-{state}.json"
        if not refresh and (CACHE / legacy).exists() and not (CACHE / name).exists():
            name = legacy
        ensure(
            name,
            URLS["osm.json"].split("?")[0]
            + "?data="
            + quote(QUERY.replace("US-TX", "US-" + state)),
            refresh,
        )
        doc = json.loads((CACHE / name).read_bytes())
        if doc.get("remark") or not doc["elements"]:
            raise ValueError("Incomplete OSM response for " + state)
        dates.append(doc["osm3s"]["timestamp_osm_base"])
        for line in osm_features(doc["elements"])[0]:
            props = line["properties"]
            if (props["kv"] or 0) < 230 or props["ref"] in ids:
                continue
            ids.add(props["ref"])
            shape = LineString(line["geometry"]["coordinates"]).simplify(0.01)
            lines.append([[round(x, 4), round(y, 4)] for x, y in shape.coords])
    data["lines"] = [feature({"type": "MultiLineString", "coordinates": lines})]
    markets = {code: key for key, item in MARKETS.items() for code in item["codes"]}
    data["plants"] = []
    for plant in inventory():
        x, y = plant["geometry"]["coordinates"]
        if not (-125 <= x <= -66 and 24 <= y <= 50):
            continue
        p = plant["properties"]
        data["plants"].append(
            feature(
                plant["geometry"],
                name=p["name"],
                mw=p["mw"],
                solarMW=p["solarMW"],
                area=p["area"] or "",
                region=markets.get(p["area"], "other"),
                ref=p["ref"],
            )
        )
    if not lines or not data["plants"]:
        raise ValueError("Incomplete overview")
    print(len(lines), "unique high-voltage ways")
    save(data, "US48", min(dates), "national")
