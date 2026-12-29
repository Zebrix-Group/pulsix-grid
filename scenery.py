"""Build the ground imagery and mapped structures behind the 3D view of each market.

Reads two public buckets without an account: Overture Maps infrastructure
(OpenStreetMap, ODbL) and ESA WorldCover Sentinel-2 composites (CC BY 4.0).
"""

import argparse
import collections
import gzip
import hashlib
import io
import itertools
import json
import math
import os
import re
import struct
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from threading import Lock

import numpy as np
import shapely

CACHE = Path(".cache")
OUT = CACHE / "scene"
BUCKET = "overturemaps-us-west-2/release/"
IMAGERY = (
    "https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N{lat:02}/"
    "ESA_WorldCover_10m_2021_v200_N{lat:02}W{lng:03}_S2RGBNIR.tif"
)
# Hosted responses stay below the function payload limit after base64.
PART = 4_000_000
FIRST_ZOOM, SITE_ZOOM = 4, 14
# Terrain frame, ground zoom and close-up tiles for each market.
SCENES = json.loads(Path("scenes.json").read_text())
WORLD = "https://naturalearth.s3.amazonaws.com/50m_raster/NE2_50M_SR_W.zip"
WORLD_ZOOM = 4
US = (-125.0, 24.4, -66.8, 49.5)
# Each has its own extract and stops at 180°.
BEYOND = {"alaska": (-180.0, 51.0, -129.0, 72.0), "hawaii": (-161.0, 18.0, -154.0, 23.0)}
POWER = ["power_tower", "power_pole", "portal", "generator", "substation", "transformer"]
# Codes for each line vertex, in bundle order. Must match web/scene/pack.ts.
# 0 has no mapped shape, so the viewer draws one typical for the voltage.
CODES = {"lattice": 1, "steel": 2, "hframe": 3, "wood": 4, "gantry": 5, "pole": 6}
UNITS = {"nuclear": 1, "coal": 2, "gas": 3}
THERMAL = ("Nuclear", "Conventional Steam Coal", "Natural Gas", "Petroleum")


def pack(header, payload=b""):
    head = json.dumps(header, separators=(",", ":")).encode()
    return struct.pack("<I", len(head)) + head + payload


def number(text, low, high):
    """First number of a tag such as "110 m". Zero when absent or implausible."""
    found = re.match(r"\s*(\d+(?:\.\d+)?)\s*(?:m|$)", text or "")
    value = float(found[1]) if found else 0
    return value if low <= value <= high else 0


def structure(kind, tags):
    """Shape family from the mapper's tags."""
    design = tags.get("design", "")
    material = tags.get("material", "")
    if kind == "portal":
        return CODES["gantry"]
    if "h-frame" in design:
        return CODES["hframe"]
    if material == "wood":
        return CODES["wood"]
    if (
        tags.get("structure") in ("tubular", "solid")
        or design == "monopolar"
        or material == "concrete"
        or (kind == "power_pole" and material)
    ):
        return CODES["steel"]
    if kind == "power_pole":
        return CODES["pole"]
    return CODES["lattice"] if tags.get("structure") == "lattice" else 0


def rectangle(shape):
    """Centre, long side, short side and bearing of the long side in metres."""
    x, y = shape.centroid.coords[0]
    mx, my = 111320 * math.cos(math.radians(y)), 111320
    flat = shapely.transform(shape, lambda p: (p - [x, y]) * [mx, my])
    ring = np.array(flat.minimum_rotated_rectangle.exterior.coords)
    sides = np.diff(ring[:3], axis=0)
    lengths = np.hypot(*sides.T)
    i = int(lengths.argmax())
    bearing = math.degrees(math.atan2(sides[i][0], sides[i][1])) % 180
    # The centre of the rectangle, not of an uneven outline.
    cx, cy = ring[:4].mean(axis=0)
    return x + cx / mx, y + cy / my, lengths[i], lengths[1 - i], bearing


def bucket():
    from pyarrow import fs

    options = {"anonymous": True, "region": "us-west-2"}
    if proxy := os.environ.get("HTTPS_PROXY"):
        options["proxy_options"] = proxy
    if ca := os.environ.get("SSL_CERT_FILE"):
        options["tls_ca_file_path"] = ca
    return fs.S3FileSystem(**options)


@lru_cache
def release():
    """The newest one. Overture removes old releases after a while."""
    from pyarrow import fs

    found = bucket().get_file_info(fs.FileSelector(BUCKET))
    return max(
        f.base_name for f in found if re.fullmatch(r"[0-9]{4}-[0-9-]{5}[.][0-9]+", f.base_name)
    )


def overture(theme):
    import pyarrow.dataset as ds

    return ds.dataset(f"{BUCKET}{release()}/{theme}/", filesystem=bucket())


def within(west, south, east, north):
    import pyarrow.compute as pc

    box = [pc.field("bbox", k) for k in ("xmin", "xmax", "ymin", "ymax")]
    return (box[0] > west) & (box[1] < east) & (box[2] > south) & (box[3] < north)


def cached(name, read):
    import pyarrow.parquet as pq

    file = OUT / f"{name}-{release()}.parquet"
    if not file.exists():
        print("Reading Overture", name, flush=True)
        pq.write_table(read(), file)
    return pq.read_table(file)


def large_thermal(grid):
    """Plants whose buildings are worth a closer look."""
    for f in grid["layers"]["plants"]:
        p = f["properties"]
        if p["mw"] >= 300 and (p["technology"] or [""])[0].startswith(THERMAL):
            yield f["geometry"]["coordinates"]


def around(x, y):
    """About 1.2 km to each side."""
    return x - 0.0128, y - 0.011, x + 0.0128, y + 0.011


def footprints():
    """Buildings beside the large plants of every prepared market.

    Finds the blocks of the source that hold them from its statistics, then
    reads each block once. One query per plant would read far more.
    """
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    spots = set()
    for region in SCENES:
        file = CACHE / f"{region}.json.gz"
        if region != "national" and file.exists():
            grid = json.loads(gzip.decompress(file.read_bytes()))
            spots.update(tuple(spot) for spot in large_thermal(grid))
    boxes = np.array([around(*spot) for spot in sorted(spots)])
    key = hashlib.sha256(boxes.tobytes()).hexdigest()[:8]
    columns = ["geometry", "height", "is_underground"]
    edges = ("xmin", "ymin", "xmax", "ymax")

    def touching(west, south, east, north):
        w, s, e, n = boxes.T
        return boxes[(w < east) & (e > west) & (s < north) & (n > south)]

    def select(path):
        with pq.ParquetFile(path, filesystem=store) as file:
            names = [file.schema.column(i).path for i in range(len(file.schema))]
            at = [names.index("bbox." + edge) for edge in edges]
            tables = []
            for i in range(file.metadata.num_row_groups):
                stats = [file.metadata.row_group(i).column(k).statistics for k in at]
                near = touching(stats[0].min, stats[1].min, stats[2].max, stats[3].max)
                if not len(near):
                    continue
                table = file.read_row_group(i, columns=[*columns, "bbox"])
                x, y = (
                    np.asarray(pc.struct_field(table["bbox"], edge).combine_chunks())
                    for edge in ("xmin", "ymin")
                )
                keep = np.zeros(len(table), bool)
                for w, s, e, n in near:
                    keep |= (x > w) & (x < e) & (y > s) & (y < n)
                tables.append(table.select(columns).filter(pa.array(keep)))
            return tables

    def read():
        from pyarrow import fs

        folder = f"{BUCKET}{release()}/theme=buildings/type=building"
        paths = [f.path for f in store.get_file_info(fs.FileSelector(folder))]
        with ThreadPoolExecutor(12) as pool:
            return pa.concat_tables(itertools.chain(*pool.map(select, sorted(paths))))

    store = bucket()
    return cached("buildings-" + key, read)


def buildings(grid, region):
    """Footprints, tanks and cooling towers beside a market's large plants."""
    import pyarrow.compute as pc

    boxes = [around(x, y) for x, y in large_thermal(grid)]

    def equipment():
        kind = pc.field("class").isin(["storage_tank", "cooling"])
        return overture("theme=base/type=infrastructure").to_table(
            filter=within(*BEYOND.get(region, US)) & kind, columns=["id", "geometry", "class"]
        )

    zone = shapely.union_all([shapely.box(*b) for b in boxes])
    shapely.prepare(zone)
    table = footprints()
    outlines = []
    for wkb, height, buried in zip(
        *(table[c].to_pylist() for c in table.column_names), strict=True
    ):
        if buried:
            continue
        shape = shapely.from_wkb(wkb)
        if not zone.contains(shape):
            continue
        for part in shapely.get_parts(shape):
            x, y = part.centroid.coords[0]
            metre = 111320 * math.cos(math.radians(y))
            area = part.area * metre * 111320
            ring = part.exterior.simplify(0.000008).coords[:-1]
            if area < 60 or len(ring) < 3:
                continue
            if not shapely.LinearRing(ring).is_ccw:
                ring = ring[::-1]
            # Very low readings come from automated height estimates.
            known = height if height and height >= 3 else 0
            outlines.append((x, y, ring, known))
    table, rounds = cached("equipment-" + (region if region in BEYOND else "us"), equipment), []
    for _, wkb, kind in zip(*(table[c].to_pylist() for c in table.column_names), strict=True):
        shape = shapely.from_wkb(wkb)
        x, y = shape.centroid.coords[0]
        if shape.geom_type == "Point" or not zone.intersects(shape.centroid):
            continue
        metre = 111320 * math.cos(math.radians(y))
        radius = math.sqrt(shape.area * metre * 111320 / math.pi)
        if 3 <= radius <= 90:
            rounds.append((x, y, radius, kind == "cooling"))
    return outlines, rounds


def power(bounds, region):
    """Mapped equipment in a box. All markets share one extract of the Lower 48."""
    import pyarrow.compute as pc

    table = cached(
        "power-" + (region if region in BEYOND else "us"),
        lambda: overture("theme=base/type=infrastructure").to_table(
            filter=within(*BEYOND.get(region, US)) & pc.field("class").isin(POWER),
            columns=["geometry", "class", "source_tags", "bbox"],
        ),
    )
    west, south, east, north = bounds
    x, y = (pc.struct_field(table["bbox"], k) for k in ("xmin", "ymin"))
    inside = pc.and_(
        pc.and_(pc.greater(x, west), pc.less(x, east)),
        pc.and_(pc.greater(y, south), pc.less(y, north)),
    )
    table = table.filter(inside)
    return zip(
        table["class"].to_pylist(),
        shapely.from_wkb(table["geometry"].to_pylist()),
        (dict(t or []) for t in table["source_tags"].to_pylist()),
        strict=True,
    )


def structures(grid, state, region):
    points, turbines, panels, yards, transformers, units = {}, [], [], [], [], []
    shapely.prepare(state)
    for kind, shape, tags in power(state.bounds, region):
        spot = shape.centroid
        # A market's box also covers its neighbors.
        if kind == "generator" and not shapely.contains_xy(state, spot.x, spot.y):
            continue
        if kind in ("power_tower", "power_pole", "portal"):
            ends = shape.coords if shape.geom_type == "LineString" else [(spot.x, spot.y)]
            for x, y, *_ in ends:
                points[(round(x, 5), round(y, 5))] = structure(kind, tags)
        elif kind == "generator" and tags.get("generator:source") == "wind":
            hub = number(tags.get("height:hub"), 20, 200)
            rotor = number(tags.get("rotor:diameter"), 5, 220)
            turbines.append((spot.x, spot.y, hub, rotor))
        elif kind == "generator" and tags.get("generator:source") == "solar":
            if shape.geom_type != "Polygon" or tags.get("location") in ("roof", "rooftop"):
                continue
            x, y, long, short, bearing = rectangle(shape)
            # Rows only. Rooftop arrays and block outlines are neither.
            if 15 <= long <= 400 and 1 <= short <= 12:
                panels.append((x, y, long, short, bearing))
        elif kind == "generator" and tags.get("generator:source") in UNITS:
            units.append((spot.x, spot.y, UNITS[tags["generator:source"]]))
        elif kind == "substation" and shape.geom_type.endswith("Polygon"):
            x, y, long, short, bearing = rectangle(shape)
            if short >= 8:
                yards.append((x, y, min(long, 1500), min(short, 1500), bearing))
        elif kind == "transformer" and "pole" not in tags.get("location", ""):
            transformers.append((spot.x, spot.y))
    codes = bytearray()
    for line in grid["layers"]["lines"]:
        if line["geometry"]["type"] == "LineString":
            for x, y in line["geometry"]["coordinates"]:
                codes.append(points.get((round(x, 5), round(y, 5)), 0))

    outlines, rounds = buildings(grid, region)

    def degrees(rows, i):
        return np.array([r[i] * 1e7 for r in rows]).round().astype("<i4")

    def tenth(rows, i):
        return np.array([r[i] * 10 for r in rows]).round().astype("<u2")

    def angle(rows, i):
        return np.array([r[i] / 180 * 256 % 256 for r in rows]).astype("u1")

    def byte(rows, i):
        return np.array([r[i] for r in rows], "u1")

    def places(rows):
        return [degrees(rows, 0), degrees(rows, 1)]

    # Neighbours together, so each column compresses and loads in order.
    for rows in (turbines, panels, yards, transformers, units, outlines, rounds):
        rows.sort(key=lambda r: (int(r[0] * 10), int(r[1] * 10), r[0]))
    corners = [c for o in outlines for c in o[2]]
    columns = {
        "codes": [np.frombuffer(bytes(codes), "u1")],
        "turbines": [*places(turbines), tenth(turbines, 2), tenth(turbines, 3)],
        "panels": [*places(panels), tenth(panels, 2), tenth(panels, 3), angle(panels, 4)],
        "yards": [*places(yards), tenth(yards, 2), tenth(yards, 3), angle(yards, 4)],
        "transformers": places(transformers),
        "units": [*places(units), byte(units, 2)],
        "rounds": [*places(rounds), tenth(rounds, 2), byte(rounds, 3)],
        "buildings": [
            *places(outlines),
            tenth(outlines, 3),
            np.array([len(o[2]) for o in outlines], "<u2"),
        ],
        "corners": places(corners),
    }
    payload, layout = bytearray(), {}
    for name, value in columns.items():
        layout[name] = []
        for column in value:
            payload.extend(b"\0" * (-len(payload) % 4))
            layout[name].append([column.dtype.str[1:], len(payload), len(column)])
            payload.extend(column.tobytes())
    print({k: v[0][2] for k, v in layout.items()}, collections.Counter(codes))
    header = {"region": region, "release": release(), "columns": layout}
    body = gzip.compress(pack(header, bytes(payload)), mtime=0)
    for old in OUT.glob(f"structures-{region}*.bin"):
        old.unlink()
    for i in range(0, len(body), PART):
        (OUT / f"structures-{region}-{i // PART}.bin").write_bytes(body[i : i + PART])
    return turbines, panels


def color(raw):
    """Surface reflectance to display color, leaving empty pixels black."""
    x = np.clip((raw.astype("f4") - 150) / 2900, 0, 1) ** (1 / 1.75)
    grey = x.mean(axis=0, keepdims=True)
    return (np.clip(grey + (x - grey) * 1.25, 0, 1) * 255).round().astype("u1").transpose(1, 2, 0)


def composite(lat, lng):
    """Open one 1° square, or None where the sea has no square."""
    import rasterio

    try:
        return rasterio.open(IMAGERY.format(lat=lat, lng=-lng))
    except rasterio.errors.RasterioIOError as error:
        if "404" in str(error):
            return None
        raise


def degree(lat, lng, size):
    """One 1° square of the composite at size × size pixels, north up."""
    from rasterio.enums import Resampling

    file = OUT / f"s2-{lat}-{lng}-{size}.npy"
    if not file.exists():
        source = composite(lat, lng)
        if not source:
            return None
        with source as d:
            raw = d.read([1, 2, 3], out_shape=(3, size, size), resampling=Resampling.average)
        np.save(file, color(raw))
    return np.load(file)


def lookup(z, x, y):
    """Longitude and latitude of the 256 × 256 pixel centres of a map tile."""
    n = 2**z
    lng = (x + (np.arange(256) + 0.5) / 256) / n * 360 - 180
    t = math.pi * (1 - 2 * (y + (np.arange(256) + 0.5) / 256) / n)
    return lng, np.degrees(np.arctan(np.sinh(t)))


def bilinear(image, row, column):
    row = np.clip(row, 0, image.shape[0] - 1.001)
    column = np.clip(column, 0, image.shape[1] - 1.001)
    j, i = row.astype(int), column.astype(int)
    v, u = (row - j)[:, None, None], (column - i)[None, :, None]
    a, b = image[j], image[j + 1]
    top = a[:, i] * (1 - u) + a[:, i + 1] * u
    return (top * (1 - v) + (b[:, i] * (1 - u) + b[:, i + 1] * u) * v).round().astype("u1")


def tile_of(lng, lat, z):
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
    return int((lng + 180) / 360 * 2**z), int(y * 2**z)


def webp(pixels, quality):
    from PIL import Image

    # An alpha channel costs bytes even when nothing is clear.
    if pixels.shape[2] == 4 and pixels[..., 3].min() == 255:
        pixels = pixels[..., :3]
    image = Image.fromarray(pixels)
    out = io.BytesIO()
    image.save(out, "WEBP", quality=quality, method=5)
    return out.getvalue()


def check(state, missing):
    """Only open sea may lack a square. A changed path must not pass as sea."""
    lost = [
        c
        for c in missing
        if state.intersection(shapely.box(c[1], c[0], c[1] + 1, c[0] + 1)).area > 0.05
    ]
    if lost:
        raise ValueError(f"Missing imagery over land: {lost}")


def write_parts(name, tiles, **extra):
    """Split tiles over a few files. The viewer always loads every one."""
    for old in OUT.glob(name + "-*.bin"):
        old.unlink()
    parts, size = [[]], 0
    for tile, body in tiles:
        if size + len(body) > PART:
            parts.append([])
            size = 0
        parts[-1].append((tile, body))
        size += len(body)
    for i, part in enumerate(parts):
        index, payload = [], bytearray()
        for tile, body in part:
            index.append([*tile, len(payload), len(body)])
            payload.extend(body)
        header = {"part": i, "parts": len(parts), "tiles": index, **extra}
        (OUT / f"{name}-{i}.bin").write_bytes(pack(header, bytes(payload)))
    print(name, len(tiles), "tiles", sum(len(b) for _, b in tiles) // 1000, "kB")


def state_tiles(state, region, pool):
    top_zoom = SCENES[region]["ground"]
    west, south, east, north = state.bounds
    size = {11: 2000, 10: 1000, 9: 500, 8: 250}[top_zoom]
    left, top = math.floor(west), math.ceil(north)
    across, down = math.ceil(east) - left, top - math.floor(south)
    # GEOS indexes a shape as it is queried, so threads must take turns.
    geometry = Lock()
    mosaic = np.zeros((down * size, across * size, 3), "u1")

    def load(cell):
        i, j = cell
        lat, lng = top - 1 - j, left + i
        with geometry:
            inland = state.intersects(shapely.box(lng, lat, lng + 1, lat + 1))
        if inland:
            image = degree(lat, lng, size)
            if image is None:
                return lat, lng
            mosaic[j * size : (j + 1) * size, i * size : (i + 1) * size] = image
        return None

    cells = [(i, j) for i in range(across) for j in range(down)]
    check(state, [c for c in pool.map(load, cells) if c])
    soft = state.buffer(0.004)
    shapely.prepare(soft)
    x0, y0 = tile_of(west, north, top_zoom)
    x1, y1 = tile_of(east, south, top_zoom)

    images = {}

    def render(tile):
        x, y = tile
        lng, lat = lookup(top_zoom, x, y)
        area = shapely.box(lng[0], lat[-1], lng[-1], lat[0])
        with geometry:
            if not soft.intersects(area):
                return
            gx, gy = np.meshgrid(lng, lat)
            whole = soft.contains(area)
            alpha = np.full(gx.shape, 255, "u1")
            if not whole:
                alpha = shapely.contains_xy(soft, gx, gy) * np.uint8(255)
        rgb = bilinear(mosaic, (top - lat) * size - 0.5, (lng - left) * size - 0.5)
        images[(top_zoom, x, y)] = np.dstack([rgb, alpha])

    list(pool.map(render, [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]))
    for z in range(top_zoom - 1, FIRST_ZOOM - 1, -1):
        for x, y in {(x // 2, y // 2) for level, x, y in list(images) if level == z + 1}:
            four = np.zeros((512, 512, 4), "f4")
            for i in (0, 1):
                for j in (0, 1):
                    child = images.get((z + 1, 2 * x + i, 2 * y + j))
                    if child is not None:
                        four[j * 256 : j * 256 + 256, i * 256 : i * 256 + 256] = child
            weight = four[..., 3:].copy()
            four[..., :3] *= weight / 255
            half = four.reshape(256, 2, 256, 2, 4).mean(axis=(1, 3))
            cover = np.maximum(half[..., 3:], 1) / 255
            half[..., :3] = np.minimum(255, half[..., :3] / cover)
            images[(z, x, y)] = half.round().astype("u1")
    ordered = sorted(images, key=lambda t: (t[0], t[1] // 8, t[2] // 8, t))
    bodies = pool.map(lambda t: webp(images[t], 62), ordered)
    write_parts(f"ground-{region}", list(zip(ordered, bodies, strict=True)))


def corridor(lines, least=345):
    """The densest 0.1° cell of high-voltage structures. Same rule as Scene.tsx."""
    cells = {}
    for f in lines:
        if f["geometry"]["type"] != "LineString" or (f["properties"].get("kv") or 0) < least:
            continue
        path = f["geometry"]["coordinates"]
        for a, b in itertools.pairwise(path):
            if math.dist(a, b) < 0.0015:
                continue
            cell = cells.setdefault((math.floor(b[0] * 10), math.floor(b[1] * 10)), [0, b])
            cell[0] += 1
    return max(cells.values(), key=lambda c: c[0])[1]


def showcase(plants, technology, rows, reach, count):
    """Middle of the largest plant whose equipment is mapped. Same rule as world.ts."""
    if len(rows) < count:
        return None
    spots = np.array([r[:2] for r in rows])
    for f in plants:
        if technology not in (f["properties"]["technology"] or [""])[0]:
            continue
        x, y = f["geometry"]["coordinates"]
        metre = 111320 * math.cos(math.radians(y))
        far = np.hypot((spots[:, 0] - x) * metre, (spots[:, 1] - y) * 111320)
        near = np.argsort(far)[:count]
        if far[near[-1]] <= reach:
            return tuple(np.median(spots[near], axis=0))
    return None


def site_tiles(grid, mapped, region, pool):
    from rasterio.windows import Window

    plants = sorted(grid["layers"]["plants"], key=lambda f: -f["properties"]["mw"])
    turbines, panels = mapped
    spots = [
        corridor(
            grid["layers"]["lines"],
            json.loads(Path(region + ".json").read_text()).get("corridor", 345),
        ),
        showcase(plants, "Wind", turbines, 9000, 24),
        showcase(plants, "Solar", panels, 2500, 600),
    ]
    spots = [spot for spot in spots if spot]
    first = {}
    for f in plants:
        first.setdefault((f["properties"]["technology"] or [""])[0], f)
    spots += [f["geometry"]["coordinates"] for f in [*first.values(), *plants]]
    wanted = {}
    for n, (lng, lat) in enumerate(spots):
        x, y = tile_of(lng, lat, SITE_ZOOM)
        # More room around the corridor and the largest site of each kind.
        reach = 3 if n < 3 else 2 if n < 14 else 1
        for j in range(-reach, reach + 1):
            for i in range(-reach, reach + 1):
                if len(wanted) < SCENES[region]["sites"]:
                    wanted[(x + i, y + j)] = True
    squares = collections.defaultdict(list)
    for x, y in wanted:
        lng, lat = lookup(SITE_ZOOM, x, y)
        for a in {math.floor(lat[0]), math.floor(lat[-1])}:
            for b in {math.floor(lng[0]), math.floor(lng[-1])}:
                squares[(a, b)].append((x, y))
    blank = lambda: np.zeros((256, 256, 3), "u1")
    images = collections.defaultdict(blank)

    def load(item):
        (lat0, lng0), tiles = item
        out = []
        source = composite(lat0, lng0)
        if not source:
            return out
        with source as d:
            scale = d.width
            for x, y in tiles:
                lng, lat = lookup(SITE_ZOOM, x, y)
                rows, columns = (lat0 + 1 - lat) * scale - 0.5, (lng - lng0) * scale - 0.5
                j, i = max(0, int(rows[0]) - 1), max(0, int(columns[0]) - 1)
                h = min(scale, int(rows[-1]) + 3) - j
                w = min(scale, int(columns[-1]) + 3) - i
                if h < 2 or w < 2:
                    continue
                rgb = color(d.read([1, 2, 3], window=Window(i, j, w, h)))
                inside = ((lat >= lat0) & (lat < lat0 + 1))[:, None] & (
                    (lng >= lng0) & (lng < lng0 + 1)
                )
                out.append(((x, y), bilinear(rgb, rows - j, columns - i), inside))
        return out

    for square in pool.map(load, squares.items()):
        for tile, rgb, inside in square:
            images[tile][inside] = rgb[inside]
    ordered = sorted(images, key=lambda t: (t[0] // 32, t[1] // 32, t))
    bodies = pool.map(lambda t: webp(images[t], 60), ordered)
    write_parts(
        f"detail-{region}",
        [((SITE_ZOOM, *t), b) for t, b in zip(ordered, bodies, strict=True)],
    )


def world_tiles(pool):
    """Natural Earth II behind the globe, where there is no satellite composite."""
    import zipfile
    from urllib.request import urlopen

    from PIL import Image

    file = CACHE / "world.zip"
    if not file.exists():
        print("Reading Natural Earth II", flush=True)
        partial = file.with_suffix(".tmp")
        with urlopen(WORLD, timeout=120) as response:
            partial.write_bytes(response.read())
        partial.replace(file)
    Image.MAX_IMAGE_PIXELS = None
    with zipfile.ZipFile(file) as z:
        name = next(n for n in z.namelist() if n.endswith(".tif"))
        with Image.open(io.BytesIO(z.read(name))) as source:
            # Close to the finest tile, so nothing shimmers.
            whole = np.asarray(source.convert("RGB").resize((4096, 2048), Image.Resampling.BOX))
    tiles = [(z, x, y) for z in range(WORLD_ZOOM + 1) for x in range(2**z) for y in range(2**z)]

    def render(tile):
        lng, lat = lookup(*tile)
        step = 2 ** (WORLD_ZOOM - tile[0])
        image = whole[::step, ::step]
        scale = image.shape[0] / 180
        return webp(bilinear(image, (90 - lat) * scale - 0.5, (lng + 180) * scale - 0.5), 60)

    bodies = pool.map(render, tiles)
    write_parts("world", list(zip(tiles, bodies, strict=True)))


def national(pool):
    grid = json.loads(gzip.decompress((CACHE / "national.json.gz").read_bytes()))
    # Each state is stored as its outline.
    lines = [shapely.geometry.shape(f["geometry"]) for f in grid["layers"]["borders"]]
    land = shapely.union_all(
        [
            shapely.make_valid(shapely.Polygon(part.coords))
            for line in lines
            for part in shapely.get_parts(line)
            if len(part.coords) > 3
        ]
    )
    # Alaska and Hawaii have their own packs. The globe shows Natural Earth there.
    land = land.intersection(shapely.box(*US))
    if not 700 < land.area < 900:
        raise ValueError("Unexpected national outline")
    world_tiles(pool)
    state_tiles(land, "national", pool)


def build(region, imagery=True):
    if region == "national":
        if imagery:
            with ThreadPoolExecutor(12) as pool:
                national(pool)
        return
    grid = json.loads(gzip.decompress((CACHE / f"{region}.json.gz").read_bytes()))
    state = shapely.union_all(
        [
            shapely.make_valid(shapely.geometry.shape(f["geometry"]))
            for f in grid["layers"]["counties"]
        ]
    )
    if region in BEYOND:
        state = state.intersection(shapely.box(*BEYOND[region]))
    mapped = structures(grid, state, region)
    if imagery:
        with ThreadPoolExecutor(12) as pool:
            state_tiles(state, region, pool)
            site_tiles(grid, mapped, region, pool)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("regions", nargs="*", help="Markets to build. All when omitted")
    parser.add_argument("--structures", action="store_true", help="Skip the imagery")
    args = parser.parse_args()
    if unknown := set(args.regions) - set(SCENES):
        parser.error(f"Unknown market: {', '.join(sorted(unknown))}")
    OUT.mkdir(parents=True, exist_ok=True)
    # GDAL reads its certificate path from here.
    if ca := os.environ.get("SSL_CERT_FILE"):
        os.environ.setdefault("CURL_CA_BUNDLE", ca)
    os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "4")
    for region in args.regions or SCENES:
        print("Market", region, flush=True)
        build(region, not args.structures)


if __name__ == "__main__":
    main()
