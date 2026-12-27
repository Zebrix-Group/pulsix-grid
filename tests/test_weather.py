import base64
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
