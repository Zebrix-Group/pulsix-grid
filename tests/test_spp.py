import base64
import gzip
import json

import pytest

import hosted
import spp
from demo import example
from package_hosted import chunks

GMT = "07/01/2026 17:05:00"
T = spp.utc(GMT)


def test_hub_names_negative_and_zero_prices_and_missing_data():
    rows = [
        {"GMTIntervalEnd": GMT, "Settlement Location": key, "LMP": str(i - 1)}
        for i, key in enumerate([*spp.HUBS, "OTHER"])
    ]
    p = spp.prices(rows)
    assert p == {T: {"North": -1, "South": 0, "West": 1}}
    with pytest.raises(ValueError):
        spp.prices([{**rows[0], "LMP": "inf"}])
    market = spp.Market()
    da = {T + 55 * 60000: p[T]}
    assert market.merge([{"rt": p, "da": da}], T)["prices"]["error"] is False
    assert market.merge([{"rt": spp.prices(rows[:2]), "da": da}], T)["prices"]["error"]
    assert market.merge([{"rt": {T + 1: p[T]}}], T)["prices"]["updated"] == T


def test_balancing_area_totals_exclude_subzones_and_require_simultaneous_actuals(monkeypatch):
    rows = [
        {"GMTIntervalEnd": GMT, "BAA": area, "Reserve Zone": zone, "Spin_Clr": "3", "Supp_Clr": "1"}
        for area, zone in [("SPP", "1"), ("SPP", "SPP"), ("SWPW", "SWPW")]
    ]
    monkeypatch.setattr(spp, "report", lambda path: rows)
    assert spp.interval("reserves", T) == {T: 8}
    rows.pop()
    assert spp.interval("reserves", T) == {}
    rows[:] = [
        {"GMTInterval": GMT, "BAA": area, "Actual": "12", "STLF": "20"} for area in spp.AREAS
    ]
    assert spp.interval("demand", T) == {T: 24}
    rows[1]["GMTInterval"] = "07/01/2026 17:10:00"
    assert spp.interval("demand", T) == {}


def test_generation_interval_end_and_signed_storage():
    rows = [
        {
            "GMT MKT Interval": "2026-07-01T17:00:00Z",
            "BAA": area,
            "Wind Self": "1",
            "Wind Market": "9",
            "Solar Market": "0",
            "Solar Self": "0",
            "Energy Storage Self": "-4",
            "Energy Storage Market": "1",
        }
        for area in spp.AREAS
    ]
    assert spp.generation(rows) == {"fuel": {T: [20, 0]}, "storage": {T: -6}}
    rows[1]["Solar Market"] = ""
    assert spp.generation(rows) == {"fuel": {}, "storage": {T: -6}}


def test_fall_back_and_midnight_folders(monkeypatch):
    first = spp.utc("11/01/2026 06:00:00")
    second = first + spp.HOUR
    assert spp.filename(first) == "202611010100.csv"
    assert spp.filename(second) == "202611010100d.csv"
    assert spp.hourly_filename(second) == "202611010200.csv"
    assert spp.hourly_filename(second + spp.HOUR) == "202611010200d.csv"
    paths = []
    monkeypatch.setattr(spp, "report", lambda path: paths.append(path) or [])
    midnight = spp.utc("01/01/2027 06:00:00")
    spp.interval("rt", midnight)
    spp.interval("reserves", midnight)
    assert "/2026/12/By_Interval/31/RTBM-LMP-SL-202701010000.csv" in paths[0]
    assert "/2026/12/31/RTBM-OR-202701010000.csv" in paths[1]


def test_forecasts_previous_file_fallback_and_no_missing_area_substitution(monkeypatch):
    now = T - 5 * 60000
    monkeypatch.setattr(spp.time, "time", lambda: now / 1000)
    end = "07/01/2026 18:00:00"
    rows = [
        {
            "GMTIntervalEnd": end,
            "BAA": area,
            "MTLF": "21",
            "Wind Forecast MW": "4",
            "Solar Forecast MW": "0",
        }
        for area in spp.AREAS
    ]

    def report(path):
        if "1200.csv" in path:
            raise OSError("not yet available")
        return rows

    monkeypatch.setattr(spp, "report", report)
    assert spp.forecast("demand") == (now, {spp.utc(end): 42})
    assert spp.forecast("renewable") == (now, {spp.utc(end): (8, 0)})
    rows.pop()
    with pytest.raises(ValueError):
        spp.forecast("demand")


def test_snapshot_isolates_failed_reports_and_caches_success(monkeypatch):
    now = [T]
    monkeypatch.setattr(spp.time, "time", lambda: now[0] / 1000)
    calls = []

    def report(path):
        calls.append(path)
        if path.startswith(("rtbm-", "da-")):
            stamp = GMT if path.startswith("rtbm-") else "07/01/2026 18:00:00"
            return [
                {"GMTIntervalEnd": stamp, "Settlement Location": key, "LMP": "0"}
                for key in spp.HUBS
            ]
        raise OSError("offline")

    monkeypatch.setattr(spp, "report", report)
    market = spp.Market()
    d = market.snapshot()
    assert d["fuel"]["error"] and not d["prices"]["error"]
    count = len(calls)
    assert market.snapshot() == d and len(calls) == count
    now[0] += spp.STEP
    market.snapshot()
    assert sum(p.startswith("da-") for p in calls) == 1


def test_spp_routes_and_examples_are_public_only(monkeypatch):
    data = chunks({"layers": {"lines": [1], "stations": [2], "roads": [3]}}, "spp")
    assert all(hosted.allowed("data/" + name) for name in data)
    assert json.loads(gzip.decompress(data["spp.json"]))["roadChunks"]
    assert (
        sum(len(s["meter"]["days"][0]["channels"]) for s in example(None, None, southwest=True))
        == 5
    )
    monkeypatch.setattr(spp.market, "snapshot", lambda: {"spp": 1})
    monkeypatch.setattr(hosted.weather, "get", lambda kind: json.dumps(kind).encode())

    def request(path):
        return hosted.handler(
            {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/grid/map/api/" + path},
            None,
        )

    assert json.loads(base64.b64decode(request("spp")["body"])) == {"spp": 1}
    for k in ("forecast", "storms", "solar", "stations"):
        assert json.loads(base64.b64decode(request("weather/spp/" + k)["body"])) == "spp/" + k
    for path in ("spp/meters", "weather/spp/../solar", "weather/spp/unknown"):
        assert request(path)["statusCode"] == 404
