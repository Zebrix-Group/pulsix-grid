import pytest

from prepare import osm_features, plants
from server import Cache, public_path, readings


def test_real_geometry_and_unknown_voltage():
    way = {
        "id": 1,
        "type": "way",
        "tags": {"power": "line", "voltage": "138000;345000"},
        "geometry": [{"lon": -98, "lat": 30}, {"lon": -97, "lat": 32}],
    }
    sub = {
        "id": 2,
        "type": "way",
        "tags": {"power": "substation"},
        "center": {"lon": -99, "lat": 31},
    }
    lines, subs = osm_features([way, sub])
    assert lines[0]["geometry"]["coordinates"] == [[-98, 30], [-97, 32]]
    assert lines[0]["properties"]["kv"] == 345
    assert subs[0]["properties"]["kv"] is None


def test_sum_generators_once_per_plant():
    g = {
        "Plant ID": 10,
        "Plant Name": "Plant",
        "Plant State": "TX",
        "Nameplate Capacity (MW)": 2,
        "Technology": "Wind",
        "Latitude": 30,
        "Longitude": -99,
        "Balancing Authority Code": "ERCO",
    }
    results = plants([g, g, {**g, "Plant State": "OK", "Plant ID": 22}], "TX")
    assert len(results) == 1 and results[0]["properties"]["mw"] == 4
    hybrid = plants(
        [
            {**g, "Technology": "Solar Photovoltaic"},
            {**g, "Technology": "Batteries"},
            {
                **g,
                "Technology": "Solar Thermal without Energy Storage",
                "Energy Source Code": "SUN",
            },
        ]
    )[0]["properties"]
    assert hybrid["mw"] == 6 and hybrid["solarMW"] == 4


def test_market_signs_and_missing():
    data = {
        "rtSppData": [{"interval": 900000, "lzWest": -4.5}],
        "damSppData": [{"interval": 3600000, "lzWest": 0}],
    }
    assert readings("prices", data)["rt"][0][1]["West"] == -4.5
    assert readings("prices", data)["da"][0][1]["West"] == 0
    assert readings(
        "demand",
        {
            "data": [
                {"forecast": 1, "epoch": 2, "demand": 1},
                {"forecast": 0, "epoch": 1, "demand": 0},
            ]
        },
    ) == [[1, 0]]
    with pytest.raises(ValueError):
        readings("storage", {"currentDay": {"data": [{"epoch": 1, "netOutput": float("nan")}]}})


def test_cache_keeps_last_good(tmp_path):
    cache = Cache(tmp_path)
    good = {
        "lastUpdated": "2026-12-26 18:30:00-0600",
        "data": [{"epoch": 1798331400000, "forecast": 0, "demand": 8}],
    }
    cache.refresh("demand", lambda _: good)
    cache.refresh("demand", lambda _: {})
    assert cache.items["demand"]["series"] == [[1798331400000, 8]]
    assert cache.items["demand"]["error"]
    assert Cache(tmp_path).items["demand"]["series"] == [[1798331400000, 8]]


def test_private_files_never_served():
    for p in [
        "/.env",
        "/../data/twins/scene.json",
        "/data/../../.env",
        "/assets/../../secret.js",
        "/data/scene.json",
        "/assets/%2e%2e%2fsecret.js",
        "/server.py",
    ]:
        assert public_path(p) is None
