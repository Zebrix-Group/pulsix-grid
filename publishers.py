"""Additional utility publisher layers, validated before archive fallback."""

import json
from collections import defaultdict

import shapely as sh

from publisher_ids import LAYERS, PROVIDERS


def filename(layer, offset):
    return f"areas-{layer}-{offset}.geojson"


def pages(layer):
    offset = 0
    for url, count, digest in LAYERS[layer][2]:
        yield filename(layer, offset), url, count, digest
        offset += count


FILES = {name: (url, digest) for layer in LAYERS for name, url, _, digest in pages(layer)}


def read_groups(cache, layer):
    field, oid, _ = LAYERS[layer]
    groups = defaultdict(list)
    previous = -1
    for name, _, count, _ in pages(layer):
        page = json.loads((cache / name).read_bytes())
        rows = page["features"]
        if len(rows) != count or (
            page.get("exceededTransferLimit") and name == list(pages(layer))[-1][0]
        ):
            raise ValueError(f"Incomplete layer {name}")
        for row in rows:
            props = row["properties"]
            index = props[oid]
            if index <= previous:
                raise ValueError(f"Unordered or duplicate ID in {name}")
            previous = index
            # Some single-provider layers carry no name attribute.
            provider = layer if layer in {"tx1", "ga", "fl"} else (props[field] or "").strip()
            if layer == "ks1" and provider == "MUNICIPAL":
                provider = props["MUN_NAME"].strip()
            if provider:
                groups[provider].append((index, row))
    return {group[0][0]: group for group in groups.values()}


def merge(rows, layer):
    pieces = []
    for _, row in rows:
        raw = row["geometry"]
        if not raw or raw["type"] not in ("Polygon", "MultiPolygon"):
            raise ValueError("Missing or non-polygon publisher geometry")
        g = sh.geometry.shape(raw)
        # The pinned queries include zero-width slivers along boundaries.
        # Only skip those if repair also leaves no area. Never drop a provider.
        if not g.is_valid:
            zero = g.area == 0
            g = sh.make_valid(g, method="structure", keep_collapsed=False)
            if zero and layer in {"ks1", "ms1"} and g.area == 0:
                continue
        if g.is_empty or not g.is_valid or g.area <= 0:
            raise ValueError("Collapsed publisher geometry")
        pieces.append(g)
    if not pieces:
        raise ValueError("Empty publisher group")
    return sh.union_all(pieces)


# County reporting is a sanity check, not a boundary. Review exceptions
# against named certificates or publisher maps. Alaska shorelines and
# obsolete census areas need separate checks against community locations.
MINIMUM = {
    "17898-AK": 0.21,
    "14276-KS": 0.44,
    "9463-KS": 0.80,
    "2849-MS": 0.69,
    "14078-MS": 0.55,
    "18943-MS": 0.74,
    "10243-WI": 0.66,
    "207-CA": 0.89,
    "8797-MA": 0.85,
    "1176-OR": 0.75,
}
# These localities lack current EIA county IDs. Interior Census points may
# be offshore or outside the certificated area. Use proximity only to flag
# implausible joins, never to draw or extend polygons.
PLACE_DISTANCE = {
    3465: 0.24,
    4329: 0.02,
    14856: 0.04,
    21015: 0.27,
    1747: 0.025,
    18480: 0.015,
    5721: 0.13,
}


# These places straddle county lines or have additional counties in
# commission records. Keep these exceptions out of reporting and the archive.
EXTRA_COUNTIES = {
    "3029-IA": ("19153",),
    "6210-IA": ("19187",),
    "5518-IA": ("19011",),
    "8214-IA": ("19041",),
    "14724-KY": ("21143", "21033"),
    "59505-IN": ("18179",),
    "20021-IN": ("18149", "18091"),
    "12840-IN": ("18165",),
    "19432-MI": ("26025",),
    "13604-MI": ("26027",),
    "11305-VT": ("50021",),
    "1299-VT": ("50005",),
    "20639-MN": ("27107",),
    "13488-MN": ("27103",),
    "13731-MN": ("27007",),
    "20134-MN": ("27077",),
    "1891-NC": ("37043",),
}


def review_counties(key, p):
    return [*p["counties"], *EXTRA_COUNTIES.get(key, ())]


def attach(cache, directory, shapes, masks, outlines, reduce_geometry, clip):
    for layer, associations in PROVIDERS.items():
        # Blue Ridge Mountain EMC publishes one map for both states.
        for st in ("ga", "nc") if layer == "ga" else (layer[:2],):
            if st.upper() in masks:
                attach_state(
                    cache,
                    directory,
                    shapes,
                    masks,
                    outlines,
                    reduce_geometry,
                    clip,
                    layer,
                    st,
                    associations,
                )


def attach_state(
    cache, directory, shapes, masks, outlines, reduce_geometry, clip, layer, st, associations
):
    state = st.upper()
    groups = read_groups(cache, layer)
    utilities = defaultdict(list)
    for index, uid in associations.items():
        utilities[uid].extend(groups[index])
    for uid, rows in utilities.items():
        key = f"{uid}-{state}"
        p = directory[key]
        if key in outlines[st] or p.get("territoryFile") or p.get("territory"):
            raise ValueError(f"Conflicting provider {key}")
        g = merge(rows, layer)
        if st in {"id", "nm", "ga", "nc", "ok"}:
            g = clip(g, masks[state])
            if g is None:
                raise ValueError(f"Empty state intersection {key}")
        if key == "19454-AK":
            # EIA lists Aleutians East. The city certificate covers
            # Unalaska in Aleutians West. Check the town directly.
            if not g.covers(sh.Point(-166.54, 53.87)):
                raise ValueError("Review City of Unalaska")
        elif p["counties"]:
            footprint = sh.union_all([shapes[c] for c in review_counties(key, p)])
            threshold = MINIMUM.get(key, 0.25 if st == "ak" else 0.90)
            if g.intersection(footprint).area < threshold * g.area:
                raise ValueError(
                    f"Review county match {key} {g.intersection(footprint).area / g.area:.4f}"
                )
        elif (
            st != "ak"
            or not p.get("referencePlace")
            or g.distance(sh.Point(*p["referencePlace"][1:])) > PLACE_DISTANCE.get(uid, 0)
        ):
            raise ValueError(f"Review place match {key}")
        if st == "ak":
            certs = sorted({r["properties"]["CertificateNumber"] for _, r in rows})
            if not all(isinstance(i, int) and i > 0 for i in certs):
                raise ValueError(f"Missing certificate {key}")
            p["certificates"] = certs
        outlines[st][key] = sh.geometry.mapping(reduce_geometry(g, 0.00022, 0.01))
        p.update(territoryFile=st, publisher=layer)
