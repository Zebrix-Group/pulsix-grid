import base64
import json
from datetime import UTC, datetime

import pytest

import eia
import hosted
import server
from demo import example
from weather import paths

T = int(datetime(2026, 11, 1, 6, tzinfo=UTC).timestamp() * 1000)
H = eia.HOUR


def reading(code, value, metric="D", period="2026-11-01T06"):
    return {
        "respondent": code,
        "period": period,
        "type": metric,
        "value": value,
        "value-units": "megawatthours",
    }


def test_us48_is_independent_and_spp_requires_both_areas(monkeypatch):
    rows = [
        reading("US48", "50"),
        reading("SWPP", "12"),
        reading("SWPW", "3"),
        reading("PJM", "0"),
        reading("PJM", None, period="2026-11-01T05"),
        reading("SWPP", "18", period="2026-11-01T05"),
        reading("US48", "55", period="2026-11-01T07"),
    ]
    monkeypatch.setattr(eia.time, "time", lambda: T / 1000)
    monkeypatch.setattr(eia.balance, "read", lambda: (eia.parse(rows), T, False))
    areas = eia.overview()["areas"]
    assert areas["national"] == [(T, 50)]
    assert areas["spp"] == [(T, 15)]
    assert areas["pjm"] == [(T, 0)]
    assert areas["nyiso"] == []


def test_gaps_negative_interchange_and_forecasts_are_separate(monkeypatch):
    reports = eia.parse(
        [
            reading("PJM", "9"),
            reading("PJM", "13", "DF", "2026-11-01T07"),
            reading("PJM", "-5", "TI"),
            reading("PJM", "1", "NG", "2026-11-01T05"),
        ]
    )
    fuel = {("PJM", "WND"): {T: 1, T - H: 8}, ("PJM", "SUN"): {T - H: 0}}
    monkeypatch.setattr(eia.time, "time", lambda: T / 1000)
    monkeypatch.setattr(eia.balance, "read", lambda: (reports, T, False))
    monkeypatch.setattr(eia.generation, "read", lambda: (fuel, T, False))
    a = eia.ADAPTERS["pjm"]
    snap = a.snapshot()
    assert snap["interchange"]["series"] == [(T, -5)]
    assert snap["fuel"]["series"] == [(T - H, [8, 0])]
    assert snap["demand"]["series"] == [(T, 9)]
    assert "prices" not in snap
    assert a.forecast("demand") == (T, {T + H: 13})
    assert a.forecast("renewable") == (None, {})


def test_bad_units_and_nonfinite_data():
    for row in [reading("PJM", "nan"), {**reading("PJM", 0), "value-units": "kW"}]:
        with pytest.raises(ValueError):
            eia.parse([row])


def test_cache_retains_failed_readings_without_refreshing_timestamp(monkeypatch):
    cache = eia.Report(False)
    prior = {("PJM", "D"): {T: 12}}
    calls = []

    def fetch(_fuel):
        calls.append(1)
        if len(calls) > 1:
            raise OSError()
        return prior

    monkeypatch.setattr(eia, "fetch", fetch)
    data, stamp, error = cache.read()
    assert not error and cache.read()[0] == data and len(calls) == 1
    cache.next = 0
    assert cache.read() == (prior, stamp, True)


def test_public_maps_and_approved_report_routes(monkeypatch):
    def api(path):
        return hosted.handler(
            {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/grid/map/api/" + path},
            None,
        )

    for region in eia.AREAS:
        url = f"data/{region}.json"
        assert hosted.allowed(url) and server.public_path("/" + url).name == region + ".json.gz"
        assert api(region + "/meters")["statusCode"] == 404
    for region in eia.HOURLY:
        assert "api/weather/" + region + "/forecast" in paths
        assert len(example(None, None, region=region)) == 3
        assert hosted.allowed(region + "-examples.json")
    for invalid in ("../pjm", "national/meters", "unknown", "weather/pjm/../storms"):
        assert api(invalid)["statusCode"] == 404
    monkeypatch.setitem(eia.ROUTES, "api/national", lambda: {"areas": {}})
    assert json.loads(base64.b64decode(api("national")["body"])) == {"areas": {}}
