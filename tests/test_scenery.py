import json
import math
import struct

import pytest

np = pytest.importorskip("numpy")
shapely = pytest.importorskip("shapely")

import scenery


def test_tags_choose_a_shape_and_missing_tags_do_not():
    code = scenery.CODES
    assert scenery.structure("power_tower", {}) == 0
    assert scenery.structure("power_tower", {"structure": "lattice"}) == code["lattice"]
    assert scenery.structure("power_tower", {"design": "guyed_h-frame"}) == code["hframe"]
    assert scenery.structure("power_tower", {"material": "wood"}) == code["wood"]
    assert scenery.structure("power_pole", {"material": "steel"}) == code["steel"]
    assert scenery.structure("power_pole", {}) == code["pole"]
    assert scenery.structure("portal", {}) == code["gantry"]


def test_sizes_need_plausible_metres():
    assert scenery.number("110 m", 5, 220) == 110
    assert scenery.number("120.5", 5, 220) == 120.5
    for text in (None, "", "35'", "900", "tall"):
        assert scenery.number(text, 5, 220) == 0


def test_rectangle_recovers_size_and_bearing():
    lat = 30
    mx = 111320 * math.cos(math.radians(lat))
    # 100 m along the northeast, 4 m across.
    a = math.radians(45)
    along = np.array([math.sin(a), math.cos(a)]) * 50
    across = np.array([math.cos(a), -math.sin(a)]) * 2
    ring = [s * along + t * across for s, t in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
    shape = shapely.Polygon([(-100 + x / mx, lat + y / 111320) for x, y in ring])
    x, y, long, short, bearing = scenery.rectangle(shape)
    assert (x, y) == pytest.approx((-100, lat), abs=1e-6)
    assert (long, short, bearing) == pytest.approx((100, 4, 45), abs=0.05)


def test_missing_land_stops_the_build_but_sea_does_not():
    state = shapely.box(-100, 30, -98, 31)
    scenery.check(state, [(29, -97)])
    with pytest.raises(ValueError, match="Missing imagery"):
        scenery.check(state, [(30, -99)])


def test_tiles_split_into_complete_parts(monkeypatch, tmp_path):
    monkeypatch.setattr(scenery, "OUT", tmp_path)
    monkeypatch.setattr(scenery, "PART", 10)
    scenery.write_parts("x", [((1, 0, 0), b"abcdef"), ((1, 1, 0), b"ghijkl"), ((1, 1, 1), b"m")])
    found = {}
    for file in sorted(tmp_path.glob("x-*.bin")):
        body = file.read_bytes()
        size = struct.unpack("<I", body[:4])[0]
        header = json.loads(body[4 : 4 + size])
        assert header["parts"] == 2
        for z, x, y, at, length in header["tiles"]:
            found[z, x, y] = body[4 + size + at :][:length]
    assert found == {(1, 0, 0): b"abcdef", (1, 1, 0): b"ghijkl", (1, 1, 1): b"m"}


def test_tile_pixels_line_up_with_the_map():
    lng, lat = scenery.lookup(1, 0, 0)
    assert lng[0] == pytest.approx(-180 + 180 / 256 / 2)
    assert lat[0] > lat[-1] > 0
    assert scenery.tile_of(-97.7, 30.3, 7) == (29, 52)
