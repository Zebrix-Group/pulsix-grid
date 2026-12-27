"""Small fabricated boundary cases only. No network access or source extracts."""

import base64
import gzip
import json
from datetime import UTC, datetime

import pytest

import hosted
import miso
import prepare
from demo import example
from package_hosted import chunks
from weather import reports

T = miso.est("2026-07-01T13:05:00")
H = miso.HOUR
END = miso.est("2026-07-01T14:00:00")


def test_market_uses_fixed_est_even_in_summer():
    assert datetime.fromtimestamp(T / 1000, UTC).hour == 18
    assert miso.ref({"RefId": "01-Jul-2026 - Interval 13:05 EST"}) == T
    with pytest.raises(ValueError):
        miso.est("2026-07-01T13:05:00+00:00")
    with pytest.raises(ValueError):
        miso.number("nan")


def test_replay_selects_hubs_and_matches_hour_ending():
    assert len(miso.HUBS) == 8
    raw = b'{"headers":["INTERVAL","CPNODE","LMP","MLC","MCC"],"data":[["2026-07-01T13:05:00","MINN.HUB","-5.10","0","0"],["2026-07-01T13:05:00","OTHER","5","0","0"]]}'
    assert miso.rolling(raw) == {T: {"Minnesota": -5.1}}
    with pytest.raises(ValueError):
        miso.rolling(raw[:-3])
    nodes = [{"name": "MS.HUB", "LMP": "0"}, {"name": "other", "LMP": "20"}]
    rt, da = miso.current(
        {
            "LMPData": {
                "RefId": "01-Jul-2026 - Interval 13:05 EST",
                "FiveMinLMP": {"PricingNode": nodes},
                "DayAheadExPostLMP": {"HourAndMin": "HE 14", "PricingNode": nodes},
            }
        }
    )
    assert rt == {T: {"Mississippi": 0}}
    assert da == {END: {"Mississippi": 0}}
    hours = ",".join(f"HE {n}" for n in range(1, 25))
    raw = (
        "Day Ahead\n07/01/2026\n\nEST\nNode,Type,Value,"
        + hours
        + "\nMS.HUB,Hub,LMP,"
        + ",".join(map(str, range(1, 25)))
    )
    prices = miso.day_ahead(raw.encode())
    assert prices[END] == {"Mississippi": 14}
    assert prices[miso.est("2026-07-02T00:00:00")] == {"Mississippi": 24}


def test_generation_demand_and_missing_values():
    readings = [
        {"INTERVALEST": "2026-07-01 1:05:00 PM", "CATEGORY": key, "ACT": value}
        for key, value in [("Wind", "200"), ("Solar", "0"), ("Battery Storage", "-30")]
    ]
    assert miso.generation({"Fuel": {"Type": readings}}) == ({T: [200, 0]}, {T: -30})
    assert miso.generation({"Fuel": {"Type": readings[:1]}}) == ({}, {})
    loads = [{"Load": {"Time": time, "Value": "35000"}} for time in ("13:05", "13:10")]
    assert miso.demand(
        {"LoadInfo": {"RefId": "01-Jul-2026 - Interval 13:05 EST", "FiveMinTotalLoad": loads}}
    ) == {T: 35000}


def test_forecast_uses_system_only_and_rolls_midnight(monkeypatch):
    rows = [
        {"region": s, "loadForecast": n, "intervalEndEst": "2026-07-01T14:00:00"}
        for s, n in (("System", 20), ("South", 2))
    ]
    assert miso.system(rows, "loadForecast") == {END: 20}
    renew = {
        "ForecastDateTimeEST": "2026-07-01 11:00:00 PM",
        "ForecastHourEndingEST": "24",
        "ForecastWindValue": None,
        "ForecastSolarValue": "0",
        "ActualSolarValue": "17",
    }
    monkeypatch.setattr(miso, "source", lambda key: (T, {"instance": [renew]}))
    assert miso.forecast("renewable") == (T, {END + 10 * H: (None, 0)})
    renew["ForecastHourEndingEST"] = "23"
    with pytest.raises(ValueError):
        miso.forecast("renewable")


def test_missing_feeds_cannot_relabel_future_or_old_measurements():
    market = miso.Market()
    prices = dict.fromkeys(miso.HUBS.values(), 12)
    current = market.merge(
        [{"reserves": {T: 20, END: 400}, "rt": {T: prices}, "da": {END: prices}}], T
    )
    assert current["reserves"]["series"] == [(T, 20)]
    assert not current["prices"]["error"]
    assert current["demand"]["error"]
    delayed = market.merge([], T + 1000)
    assert delayed["prices"]["error"] and delayed["prices"]["updated"] == T
    assert market.merge([], T + 25 * H)["prices"] == {"error": True}


def test_region_membership_and_meters():
    rows = [
        {
            "Plant State": "TX",
            "Plant ID": i,
            "Longitude": -94,
            "Latitude": 30,
            "Balancing Authority Code": area,
            "Nameplate Capacity (MW)": 100,
            "Plant Name": "Test",
            "Technology": "Wind",
        }
        for i, area in enumerate(("ERCO", "MISO"))
    ]
    assert len(prepare.plants(rows, "TX")) == 2
    assert [s["properties"]["ref"] for s in prepare.plants(rows, authority="MISO")] == ["1"]
    station = {"icaoId": "KMSP", "lat": 44.88, "lon": -93.23, "temp": 0, "obsTime": T / 1000}
    assert reports([station], T / 1000) == []
    assert (
        reports([station], T / 1000, miso.PROFILE["airports"], miso.PROFILE["bounds"])[0]["id"]
        == "kmsp"
    )
    assert len(example(None, None, midcontinent=True)[0]["meter"]["days"][0]["channels"]) == 3


def test_public_miso_package_and_routes(monkeypatch):
    data = chunks(
        {"layers": {"lines": [1], "stations": list(range(12001)), "roads": [7], "plants": [8]}},
        "miso",
    )
    manifest = json.loads(gzip.decompress(data["miso.json"]))
    assert all(hosted.allowed("data/" + key) for key in data)
    assert (
        sum(len(json.loads(gzip.decompress(data[key]))["stations"]) for key in manifest["chunks"])
        == 12001
    )
    assert json.loads(gzip.decompress(data[manifest["roadChunks"][0]])) == [7]
    monkeypatch.setattr(hosted.market, "snapshot", lambda: {"sample": 1})
    monkeypatch.setattr(hosted.weather, "get", lambda kind: json.dumps(kind).encode())

    def request(path):
        return hosted.handler(
            {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/grid/map/api/" + path},
            None,
        )

    assert json.loads(base64.b64decode(request("miso")["body"])) == {"sample": 1}
    assert json.loads(base64.b64decode(request("weather/miso/solar")["body"])) == "miso/solar"
    for path in ("miso/meters", "weather/miso/unknown", "weather/miso/../solar"):
        assert request(path)["statusCode"] == 404
