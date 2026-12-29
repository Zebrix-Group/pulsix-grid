import base64
import json
from datetime import UTC, datetime
from itertools import pairwise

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


def test_failed_reports_are_requested_again_sooner(monkeypatch):
    clock, up, calls = [1000], [False], []

    def fetch(_fuel):
        calls.append(clock[0])
        if not up[0]:
            raise OSError()
        return {("PJM", "D"): {T: 12}}

    monkeypatch.setattr(eia.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(eia, "fetch", fetch)
    report = eia.Report(False)
    for _ in range(4000):
        report.read()
        clock[0] += 1
    # Repeated failures back off to the regular interval to respect EIA limits.
    assert [b - a for a, b in pairwise(calls)] == [60, 120, 240, 480, 900, 900, 900]
    up[0] = True
    clock[0] = report.next
    assert report.read()[2] is False
    calls.clear()
    clock[0] += 899
    report.read()
    assert not calls
    up[0] = False
    clock[0] += 1
    assert report.read()[2] is True and report.next == clock[0] + 60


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


@pytest.mark.parametrize("path", ["national", "output", "carbon"])
def test_failed_reports_are_not_cached_like_good_ones(monkeypatch, path):
    def cached(error):
        monkeypatch.setitem(eia.ROUTES, "api/" + path, lambda: {"error": error, "areas": {}})
        event = {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/api/" + path}
        return hosted.handler(event, None)["headers"]["cache-control"]

    assert cached(False) == "public,max-age=600"
    assert cached(True) == "public,max-age=5"


def test_output_keeps_gaps_and_ends_when_most_areas_report(monkeypatch):
    ends = {T - H: 40, T: 50}
    seven = {("PJM", "NG"): ends, ("PJM", "SUN"): {T - H: 5}, ("PJM", "SNB"): {T - H: -9}}
    seven |= {("US48", "NG"): ends, ("PJM", "BAT"): {T - H: -7, T: 3}}
    rest = {(code, "WAT"): {T - H: 1.6} for code in ("BPAT", "TVA")}
    monkeypatch.setattr(eia.time, "time", lambda: T / 1000)
    monkeypatch.setattr(eia.generation, "read", lambda: (seven, T, False))
    monkeypatch.setattr(eia.neighbors, "read", lambda: (rest, T, False))
    day = eia.output()
    # Only one of three areas has the last hour.
    assert day["hours"] == [T - H] and not day["error"]
    assert day["areas"]["PJM"] == {"BAT": [0], "NG": [40], "SUN": [5]}
    assert day["areas"]["BPAT"] == {"WAT": [2]}
    assert "US48" not in day["areas"]
    # The seven markets still stand when the others fail.
    monkeypatch.setattr(eia.neighbors, "read", lambda: ({}, 0, True))
    day = eia.output()
    assert day["error"] and day["hours"] == [T - H, T]
    assert day["areas"]["PJM"]["SUN"] == [5, None]


def test_neighbors_read_every_page(monkeypatch):
    calls = []

    def source(url, *_args, **_kwargs):
        calls.append(url)
        n = 5000 if "offset=0" in url else 10
        row = {**reading("TVA", "4"), "fueltype": "NUC"}
        return json.dumps({"response": {"total": "5010", "data": [row] * n}}).encode()

    monkeypatch.setattr(eia, "download", source)
    data, _, error = eia.Report(True, neighbors=True).read()
    assert not error and data == {("TVA", "NUC"): {T: 4}}
    assert len(calls) == 2 and "offset=5000" in calls[1]
    assert not set(eia.NEIGHBORS) & set(eia.CODES)
