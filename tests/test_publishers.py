import json
from collections import defaultdict

import pytest
import shapely as sh

import publishers as pub
import service_areas as areas


def test_snapshot_contract():
    assert set(pub.PROVIDERS) == set(pub.LAYERS)
    assert pub.FILES.items() <= areas.FILES.items()
    for layer, ids in pub.PROVIDERS.items():
        assert ids and all(uid > 0 for uid in ids.values())
        for filename, url, count, digest in pub.pages(layer):
            assert pub.FILES[filename] == (url, digest)
            assert count > 0 and url.startswith("https://")
            assert len(bytes.fromhex(digest)) == 32


def test_join_paged_certificates(tmp_path, monkeypatch):
    def put(offset, oid, more):
        raw = sh.geometry.mapping(sh.box(offset, 0, offset + 1, 1))
        row = {
            "geometry": raw,
            "properties": {
                "oid": oid,
                "agency": " City " if offset else "City",
                "CertificateNumber": 100 + oid,
            },
        }
        (tmp_path / pub.filename("ak1", offset)).write_text(
            json.dumps({"features": [row], "exceededTransferLimit": more})
        )

    monkeypatch.setattr(pub, "PROVIDERS", {"ak1": {2: 7}})
    monkeypatch.setitem(pub.LAYERS, "ak1", ("agency", "oid", [("a", 1, ""), ("b", 1, "")]))
    put(0, 2, True)
    put(1, 2, False)
    with pytest.raises(ValueError, match="duplicate"):
        pub.read_groups(tmp_path, "ak1")
    put(1, 3, True)
    with pytest.raises(ValueError, match="Incomplete"):
        pub.read_groups(tmp_path, "ak1")
    put(1, 3, False)
    mask = sh.box(0, 0, 2, 1)
    outlines = defaultdict(dict)
    profiles = {"7-AK": {"counties": ["a"]}}

    def run(county):
        pub.attach(
            tmp_path,
            profiles,
            {"a": county},
            {"AK": mask},
            outlines,
            areas.reduced,
            areas.within_state,
        )

    with pytest.raises(ValueError, match="county match"):
        run(sh.box(3, 3, 4, 4))
    run(mask)
    assert profiles["7-AK"]["certificates"] == [102, 103]
    assert profiles["7-AK"]["publisher"] == "ak1"
    assert sh.geometry.shape(outlines["ak"]["7-AK"]).equals(mask)
    with pytest.raises(ValueError, match="Conflicting"):
        run(mask)


def test_cross_border_provider(tmp_path, monkeypatch):
    monkeypatch.setattr(pub, "PROVIDERS", {"ga": {1: 1891}})
    row = {"geometry": sh.geometry.mapping(sh.box(0, 0, 2, 1)), "properties": {"FID": 1}}
    (tmp_path / pub.filename("ga", 0)).write_text(json.dumps({"features": [row]}))
    masks = {"GA": sh.box(0, 0, 1, 1), "NC": sh.box(1, 0, 2, 1)}
    profiles = {f"1891-{s}": {"counties": [s]} for s in masks}
    outlines = defaultdict(dict)
    pub.attach(
        tmp_path,
        profiles,
        {**masks, "37043": masks["NC"]},
        masks,
        outlines,
        areas.reduced,
        areas.within_state,
    )
    for state, mask in masks.items():
        key = f"1891-{state}"
        assert sh.geometry.shape(outlines[state.lower()][key]).equals(mask)
        assert profiles[key]["counties"] == [state]


def test_zero_area_source_rows():
    line = {"geometry": {"type": "Polygon", "coordinates": [[[0, 0], [0, 1], [0, 2], [0, 0]]]}}
    square = {"geometry": sh.geometry.mapping(sh.box(0, 0, 1, 1))}
    assert pub.merge([(1, line), (2, square)], "ks1").area == 1
    with pytest.raises(ValueError):
        pub.merge([(1, line)], "ks1")
    with pytest.raises(ValueError):
        pub.merge([(1, line), (2, square)], "ak1")
    with pytest.raises(ValueError):
        pub.merge([(1, {"geometry": None})], "ms1")
