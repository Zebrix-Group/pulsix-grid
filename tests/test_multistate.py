import gzip
import json

import pytest
import shapely as sh

import eia
import hosted
import server
import service_areas as area


def test_declared_coverage():
    assert set(area.STATES) == set(area.PROVIDERS) == set(eia.AREA_FILES) - {"mn", "us"}
    for state, ids in area.PROVIDERS.items():
        assert ids and len(set(ids.values())) == len(ids)
        assert any(key.endswith("-" + state.upper()) for key in area.CHECKS)
    for key in eia.AREA_FILES:
        path = f"data/utility-areas-{key}.json"
        assert hosted.allowed(path)
        assert server.public_path("/" + path).name == path[5:] + ".gz"
    assert not hosted.allowed("data/utility-areas-xx.json")
    assert not hosted.allowed("data/ky-electric-areas.geojson")


def test_disconnected_parts_and_holes():
    shell = sh.box(0, 0, 4, 4)
    hole = sh.reverse(sh.box(1, 1, 2, 2))
    nested = sh.MultiPolygon([shell, hole])
    assert not nested.is_valid
    data = [(1, sh.geometry.mapping(nested)), (4, sh.geometry.mapping(sh.box(5, 5, 6, 6)))]
    g = area.geometry(data, "ia")
    assert g.is_valid and g.area == 16
    assert not g.covers(sh.Point(1.5, 1.5))
    assert g.covers(sh.Point(5.5, 5.5))
    with pytest.raises(ValueError, match="Repair"):
        area.geometry([(7, sh.geometry.mapping(sh.MultiPolygon([shell, sh.reverse(hole)])))], "ia")
    with pytest.raises(ValueError):
        area.geometry([(1170, None)], "ia")


def test_publisher_names_and_truncation(tmp_path, monkeypatch):
    shape = sh.geometry.mapping(sh.box(1, 1, 2, 2))
    rows = [
        {"properties": {"objectid": oid, "name": name}, "geometry": shape}
        for oid, name in [(8, "A"), (5, " A "), (9, "A Cooperative"), (1, "")]
    ]
    groups = area.groups(rows, "name")
    assert set(groups) == {5, 9} and len(groups[5][1]) == 2
    monkeypatch.setitem(area.STATES, "xx", ("", "", "name", 4))
    monkeypatch.setitem(area.PROVIDERS, "xx", {5: 10})
    folder = tmp_path / "cache"
    folder.mkdir()
    src = folder / "xx-electric-areas.geojson"
    src.write_text(json.dumps({"features": rows, "exceededTransferLimit": True}))
    with pytest.raises(ValueError, match="Incomplete"):
        area.build("xx", folder, {}, [])
    src.write_text(json.dumps({"features": rows}))
    profiles = {"10-XX": {"state": "XX", "counties": [0]}, "99-TX": {"territory": shape}}
    with pytest.raises(ValueError, match="Review"):
        area.build("xx", folder, profiles, [{"geometry": sh.geometry.mapping(sh.box(5, 5, 6, 6))}])
    area.build("xx", folder, profiles, [{"geometry": shape}])
    area.national(folder, profiles)
    assert profiles["10-XX"]["territoryFile"] == "xx"
    doc = json.loads(gzip.decompress((tmp_path / "utility-areas-us.json.gz").read_bytes()))
    assert set(doc["areas"]) == set(profiles)
