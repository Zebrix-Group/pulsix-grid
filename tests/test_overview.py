import pytest

pytest.importorskip("shapely")
from national import high_voltage, plant_sites
from prepare import point


def plant(lon, lat, ref, area=None):
    return point(lon, lat, ref=ref, name=ref, mw=5, solarMW=0, area=area)


def test_overview_covers_all_fifty_states():
    texas = plant(-97, 31, "1", "ERCO")
    honolulu = plant(-158, 21.4, "2", "HECO")
    anchorage = plant(-150, 61, "3")
    shemya = plant(174.1, 52.7, "4")
    nowhere = plant(0, 0, "5")
    sites = plant_sites([texas, honolulu, anchorage, shemya, nowhere], {"ERCO": "texas"})
    assert [(s["properties"]["ref"], s["properties"]["region"]) for s in sites] == [
        ("1", "texas"),
        ("2", "other"),
        ("3", "other"),
        ("4", "other"),
    ]
    assert sites[2]["properties"]["area"] == ""
    # A state that drops out of the inventory must not pass unnoticed.
    with pytest.raises(ValueError, match="Hawaii"):
        plant_sites([texas, anchorage], {})


def test_transmission_cutoff_follows_the_state():
    def way(ref, kv):
        path = {"type": "LineString", "coordinates": [[-157, 21], [-157.5, 21.3]]}
        return {"properties": {"ref": ref, "kv": kv}, "geometry": path}

    ways = [way("way/1", 230), way("way/2", 69), way("way/3", 12), way("way/4", None)]
    assert len(high_voltage(ways, "HI", set())) == 2
    assert len(high_voltage(ways, "TX", set())) == 1
    # A way that crosses a state line is drawn once.
    assert high_voltage(ways, "AK", {"way/1", "way/2"}) == []
