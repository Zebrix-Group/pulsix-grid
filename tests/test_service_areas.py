import pytest
import shapely as sh

import hosted
import server
from utilities import MN_MATCHES, match_areas


def test_public_areas():
    assert hosted.allowed("data/utility-areas-mn.json")
    assert server.public_path("/data/utility-areas-mn.json").name == "utility-areas-mn.json.gz"
    for name in (
        "data/utility-areas-mn.json.gz",
        "data/utility-areas-test.json",
        "data/mnstate.geojson",
    ):
        assert not hosted.allowed(name)
        assert server.public_path("/" + name) is None
    assert len(set(MN_MATCHES.values())) == len(MN_MATCHES)
    assert MN_MATCHES[41] == 13781 and MN_MATCHES[81] == 12647
    assert 132 not in MN_MATCHES  # City of Kandiyohi and the co-op are different entities
    assert not {3, 20, 52, 116, 122, 135, 151}.intersection(MN_MATCHES)


def test_only_verified_polygons():
    county = {"geometry": sh.geometry.mapping(sh.box(-94, 44, -93, 45))}
    utility = {"state": "MN", "type": "Municipal", "counties": [0]}
    feat = {
        "properties": {"objectid": 1, "type": "Municipal"},
        "geometry": sh.geometry.mapping(sh.box(-93.6, 44.3, -93.1, 44.7)),
    }

    def apply(features, entries=None):
        return match_areas(
            features,
            {"10-MN": utility},
            [county],
            entries or {1: 10},
            "MN",
            {"10-MN": (-93.3, 44.6)},
        )

    assert apply([feat]) == {"10-MN": feat["geometry"]}
    for bad in [
        feat | {"properties": {"objectid": 1, "type": "Cooperative"}},
        feat | {"properties": {"objectid": 1, "type": "Joint Service Area"}},
        feat | {"geometry": sh.geometry.mapping(sh.box(-93.5, 44.5, -92, 45))},
        feat | {"geometry": sh.geometry.mapping(sh.box(-93.99, 44.3, -93.8, 44.9))},
        feat | {"geometry": sh.geometry.mapping(sh.Point(-93.3, 44.6))},
    ]:
        with pytest.raises(ValueError):
            apply([bad])
    with pytest.raises(ValueError):
        apply([])
    with pytest.raises(ValueError):
        apply([feat, feat | {"properties": {"objectid": 2, "type": "Municipal"}}], {1: 10, 2: 10})
