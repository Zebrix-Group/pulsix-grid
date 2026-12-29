import base64
import gzip
import json
from datetime import UTC, datetime

import pytest

import hosted
import weather

NOW = datetime(2026, 6, 5, 16, tzinfo=UTC).timestamp()
STAMP = "2026-06-05T16:00:00Z"


def test_metar_units_gaps_and_order():
    row = {"icaoId": "KAMA", "lat": 35.2, "lon": -101.7, "obsTime": NOW, "temp": 0, "wspd": 10}
    stations = weather.reports(
        [
            row,
            {**row, "temp": None, "wspd": 0, "obsTime": NOW - 3600},
            {**row, "icaoId": "OTHER"},
            {**row, "obsTime": NOW + 999},
            {**row, "wspd": True, "temp": -999},
        ],
        NOW,
    )
    assert len(stations) == 1
    assert stations[0]["rows"] == [[(NOW - 3600) * 1000, None, 0], [NOW * 1000, 32, 11.5]]
    assert stations[0]["coordinates"] == [-101.7, 35.2]


def test_solar_tail_skips_partial_rows_missing_and_bad_flags():
    def line(t, v, q):
        return f"00000 20260605 {t} 20260605 1000 2.6 -98.08 30.62 18 0 {v} {q} 20 C 0 50 0 1 1 1 0 0 0".encode()

    data = b"\n".join(
        [
            b"partial",
            line("1535", -99999, 0),
            line("1540", 0, 0),
            line("1545", 70, 1),
            line("1550", 700, 3),
            line("1600", 830, 0),
            line("1605", 840, 0),
        ]
    )
    assert weather.solar_rows(data, "Test_1", NOW)["rows"] == [
        [(NOW - 1200) * 1000, 0],
        [NOW * 1000, 830],
    ]
    with pytest.raises(ValueError):
        weather.solar_rows(b"no observations", "Test", NOW)


def test_alerts_have_valid_time_and_geometry_or_explicit_absence():
    p = {
        "id": "alert",
        "status": "Actual",
        "event": "Severe Thunderstorm Warning",
        "sent": STAMP,
        "effective": STAMP,
        "expires": "2026-06-05T17:00:00Z",
        "severity": "Severe",
        "areaDesc": "Test",
    }
    poly = [[[-99, 31], [-98, 31], [-99, 32], [-99, 31]]]
    data = {
        "type": "FeatureCollection",
        "updated": STAMP,
        "features": [
            {"properties": p, "geometry": {"type": "MultiPolygon", "coordinates": [poly, poly]}},
            {"properties": {**p, "id": "other"}, "geometry": None},
            *[
                {"properties": {**p, **change}}
                for change in (
                    {"expires": STAMP},
                    {"messageType": "Cancel"},
                    {"status": "Test"},
                    {"ends": STAMP},
                    {"event": "Heat Advisory"},
                )
            ],
        ],
    }
    events = weather.alerts(data, NOW)["alerts"]
    assert len(events) == 2
    assert events[0]["polygons"] == [poly, poly] and events[1]["polygons"] == []
    assert weather.alerts(data, NOW + 3600)["alerts"] == []
    with pytest.raises(ValueError):
        weather.alerts({}, NOW)


def test_cached_observations_survive_failure_but_alerts_do_not(monkeypatch):
    calls = []

    def loader(kind, t):
        calls.append(kind)
        if t > NOW:
            raise OSError
        return {"alerts": []} if kind == "storms" else {"stations": [{}]}

    service = weather.Weather()
    monkeypatch.setattr(weather, "load", loader)
    monkeypatch.setattr(weather.time, "time", lambda: NOW)
    for key in ("stations", "storms"):
        assert service.get(key) == service.get(key)
    assert calls == ["stations", "storms"]
    monkeypatch.setattr(weather.time, "time", lambda: NOW + 310)
    stale = json.loads(service.get("stations"))
    assert stale["error"] and stale["stations"] and stale["checked"] == NOW * 1000
    assert json.loads(service.get("storms")) == {"error": True}


def test_hosted_weather_routes_are_fixed(monkeypatch):
    monkeypatch.setattr(hosted.weather, "get", lambda kind: json.dumps({"kind": kind}).encode())
    for kind in ["stations", "storms", "solar", "forecast", "unknown", "../secret"]:
        event = {
            "requestContext": {"http": {"method": "GET"}},
            "rawPath": "/grid/map/api/weather/" + kind,
        }
        r = hosted.handler(event, None)
        if kind in weather.TTL:
            assert json.loads(base64.b64decode(r["body"])) == {"kind": kind}
        else:
            assert r["statusCode"] == 404
        event["requestContext"]["http"]["method"] = "POST"
        assert hosted.handler(event, None)["statusCode"] == 405


def test_national_weather_reaches_alaska_and_hawaii(monkeypatch):
    now = weather.instant("2026-12-29T00:10:00Z") // 1000
    names = "station_id,observation_time,latitude,longitude,temp_c,wind_speed_kt"
    rows = [
        "KAUS,2026-12-29T00:00:00Z,30.2,-97.7,20,5",
        "PANC,2026-12-29T00:00:00Z,61.2,-150,-10,5",
        "PHNL,2026-12-29T00:00:00Z,21.3,-157.9,26,5",
        # Guam and Canada are outside this map.
        "PGUM,2026-12-29T00:00:00Z,13.5,144.8,28,5",
        "CYXY,2026-12-29T00:00:00Z,60.7,-135,-20,5",
    ]
    body = gzip.compress("\n".join([names, *rows]).encode())
    monkeypatch.setattr(weather, "read", lambda url, **_: body)
    found = weather.load("national/stations", now)["stations"]
    assert {s["id"] for s in found} == {"kaus", "panc", "phnl"}


def test_states_without_reports_have_weather_but_no_forecast(monkeypatch):
    asked = []
    empty = b'{"type":"FeatureCollection","features":[],"updated":"2026-12-29T00:00:00Z"}'
    monkeypatch.setattr(weather, "read", lambda url, **_: asked.append(url) or empty)
    weather.load("alaska/storms", 0)
    weather.load("hawaii/storms", 0)
    weather.load("national/storms", 0)
    assert [u.split("area=")[1] for u in asked[:2]] == ["AK", "HI"]
    assert asked[2].endswith(",AK,HI")
    assert "api/weather/alaska/stations" in weather.paths
    assert "api/weather/alaska/forecast" not in weather.paths


@pytest.mark.parametrize("region, hours", [("alaska", 3), ("miso", 26)])
def test_only_replayed_maps_ask_for_a_day_of_stations(monkeypatch, region, hours):
    asked = []
    row = {"icaoId": "PANC", "lon": -150, "lat": 61.2, "obsTime": NOW - 60, "temp": -11}
    body = json.dumps([row, {**row, "icaoId": "KMSP", "lon": -93.2, "lat": 44.9}]).encode()
    monkeypatch.setattr(weather, "read", lambda url, **_: asked.append(url) or body)
    monkeypatch.setattr(weather.time, "sleep", lambda _: None)
    assert weather.load(f"{region}/stations", NOW)["stations"]
    assert all(url.endswith(f"&hours={hours}") for url in asked)


def test_a_dropped_station_request_is_tried_once_more(monkeypatch):
    row = {"icaoId": "PHNL", "lon": -157.9, "lat": 21.3, "obsTime": NOW - 60, "temp": 26}
    asked = []

    def read(url, **_):
        asked.append(url)
        if len(asked) == 1:
            raise OSError("502")
        return json.dumps([row]).encode()

    monkeypatch.setattr(weather, "read", read)
    monkeypatch.setattr(weather.time, "sleep", lambda _: None)
    assert len(weather.load("hawaii/stations", NOW)["stations"]) == 1
    assert len(asked) == 2
