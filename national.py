"""Build a lightweight national overview independently of detailed regional maps.

Plants, state lines and transmission cover all 50 states.
"""

import json
from urllib.parse import quote

from shapely.geometry import LineString, MultiPolygon, Point, box

from prepare import (
    CACHE,
    QUERY,
    URLS,
    ensure,
    feature,
    geography,
    inventory,
    osm_features,
    save,
)

LOWER_48 = box(-125, 24, -66, 50)
# The western Aleutians lie past 180°.
ALASKA = MultiPolygon([box(-180, 51, -129.9, 72), box(172, 51, 180, 72)])
HAWAII = box(-161, 18.5, -154.5, 22.5)
# Alaska and Hawaii move bulk power at 57 to 230 kV, so 230 kV alone would hide most of it.
CUTOFF = {"AK": 50, "HI": 50}


def plant_sites(inventory, markets):
    """Plants in the 50 states and DC, with the market each one belongs to."""
    found = dict.fromkeys(("Lower 48", "Alaska", "Hawaii"), 0)
    sites = []
    for plant in inventory:
        spot = Point(plant["geometry"]["coordinates"])
        for name, frame in zip(found, (LOWER_48, ALASKA, HAWAII), strict=True):
            if frame.covers(spot):
                break
        else:
            continue
        found[name] += 1
        p = plant["properties"]
        sites.append(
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
    if not all(found.values()):
        raise ValueError(f"Missing plants: {found}")
    print(found)
    return sites


def high_voltage(features, state, seen):
    """Simplified paths at or above a state's cutoff, each way once."""
    # Short Hawaiian lines need finer steps than long mainland ones.
    step = 0.002 if state == "HI" else 0.01
    paths = []
    for line in features:
        props = line["properties"]
        if (props["kv"] or 0) < CUTOFF.get(state, 230) or props["ref"] in seen:
            continue
        seen.add(props["ref"])
        shape = LineString(line["geometry"]["coordinates"]).simplify(step)
        paths.append([[round(x, 4), round(y, 4)] for x, y in shape.coords])
    return paths


def build_overview(refresh=False):
    from eia import MARKETS

    CACHE.mkdir(exist_ok=True)
    for name in ("county.zip", "land.zip", "plants.xlsx", "terrain.zip"):
        ensure(name, URLS[name], refresh)
    states = {"FL", "AL", "GA", "SC", "OR", "WA", "ID", "AK", "HI"}
    for region in MARKETS:
        if region != "texas":
            states.update(json.loads((CACHE.parent / (region + ".json")).read_bytes())["states"])
    if len(states) != 51:
        raise ValueError("Expected 50 states and DC")
    frame = MultiPolygon([LOWER_48, *ALASKA.geoms, HAWAII])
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
        lines += high_voltage(osm_features(doc["elements"])[0], state, ids)
    data["lines"] = [feature({"type": "MultiLineString", "coordinates": lines})]
    markets = {code: key for key, item in MARKETS.items() for code in item["codes"]}
    data["plants"] = plant_sites(inventory(), markets)
    if not lines:
        raise ValueError("Incomplete overview")
    print(len(lines), "unique high-voltage ways")
    save(data, "US48", min(dates), "national")
