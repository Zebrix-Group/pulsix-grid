"""Fictional EIA rows only. No provider credentials required."""

import base64
import gzip
import json
from urllib.parse import parse_qs, urlsplit

import eia
import hosted

H = eia.HOUR
T = 500000 * H


def mix(code, **fuels):
    base = dict.fromkeys(["NG", "SUN", "WND", "WAT", "NUC", "COL", "OIL", "OTH", "GEO"], 0)
    return {(code, k): {T: v} for k, v in (base | fuels).items()}


def test_grams_per_kwh_and_unmodeled_share():
    data = mix("PJM", NG=10, COL=20, OIL=5, SUN=40, WND=15, OTH=6, GEO=4, BAT=12, PS=-10, WAT=-5)
    (row,) = eia.carbon_hours(data, ["PJM"], T)
    kg = (10 * 0.96 + 20 * 2.31 + 5 * 2.46) * 453.59237
    assert row == {
        "end": T,
        "intensity": round(kg / 100, 2),
        "generationMWh": 100,
        "estimatedKg": round(kg, 2),
        "fossilMWh": 35,
        "unmodeledMWh": 10,
    }


def test_spp_uses_matching_hours_and_generation_weights():
    data = mix("SWPP", NG=10) | mix("SWPW", WND=90)
    (row,) = eia.carbon_hours(data, eia.AREAS["spp"], T)
    assert row["intensity"] == 43.54
    data["SWPW", "NG"] = {T - H: 0}
    assert eia.carbon_hours(data, eia.AREAS["spp"], T) == []


def test_zero_missing_and_optional_streams():
    for data in (mix("PJM"), mix("PJM", OTH=80), mix("PJM", BAT=20)):
        assert eia.carbon_hours(data, ["PJM"], T) == []
    data = mix("ISNE", SUN=40)
    del data["ISNE", "OIL"], data["ISNE", "COL"]
    assert eia.carbon_hours(data, ["ISNE"], T)[0]["intensity"] == 0
    data["ISNE", "OIL"] = {T: 10}
    assert eia.carbon_hours(data, ["ISNE"], T)[0]["intensity"] > 0
    del data["ISNE", "NG"]
    assert eia.carbon_hours(data, ["ISNE"], T) == []


def test_history_age_and_order():
    data = {k: {T - h * H: v[T] for h in range(-1, 55)} for k, v in mix("ERCO", NG=25).items()}
    hours = eia.carbon_hours(data, ["ERCO"], T)
    assert [p["end"] for p in hours] == [T - i * H for i in reversed(range(48))]
    assert eia.carbon_hours(data, ["ERCO"], T + 97 * H) == []


def test_hosted_all_markets_independent_of_us48_and_account_data(monkeypatch):
    data = {}
    for code in eia.CODES:
        data.update(mix(code, **({"SUN": 20} if code == "US48" else {"NG": 40})))
    monkeypatch.setattr(eia.time, "time", lambda: T / 1000)
    monkeypatch.setattr(eia.generation, "read", lambda: (data, T - H, True))
    response = hosted.handler(
        {
            "rawPath": "/grid/map/api/carbon",
            "requestContext": {"http": {"method": "GET"}},
            "headers": {"accept-encoding": "gzip"},
        },
        None,
    )
    body = base64.b64decode(response["body"])
    if response["headers"].get("content-encoding") == "gzip":
        body = gzip.decompress(body)
    doc = json.loads(body)
    assert response["statusCode"] == 200 and doc["error"] and doc["checked"] == T - H
    assert set(doc["areas"]) == set(eia.AREAS)
    assert doc["areas"]["national"][0]["intensity"] == 0
    assert all(doc["areas"][iso][0]["intensity"] == 435.45 for iso in eia.MARKETS)


def test_full_fuel_request_shared_with_renewables(monkeypatch):
    calls = []

    def source(url, *args, **kwargs):
        calls.append(parse_qs(urlsplit(url).query))
        rows = [
            {
                "respondent": "PJM",
                "period": "2026-10-01T02",
                "fueltype": k,
                "value": n,
                "value-units": "megawatthours",
            }
            for (_, k), v in mix("PJM", WND=32, SUN=4).items()
            for n in v.values()
        ]
        return json.dumps({"response": {"data": rows}}).encode()

    monkeypatch.setattr(eia, "download", source)
    monkeypatch.setattr(eia, "generation", eia.Report(True))
    stamp = int(eia.datetime(2026, 10, 1, 2, tzinfo=eia.UTC).timestamp() * 1000)
    monkeypatch.setattr(eia.time, "time", lambda: stamp / 1000)
    monkeypatch.setattr(eia.balance, "read", lambda: ({}, 0, True))
    assert eia.carbon()["areas"]["pjm"][0]["generationMWh"] == 36
    assert eia.ADAPTERS["pjm"].snapshot()["fuel"]["series"] == [(stamp, [32, 4])]
    assert len(calls) == 1 and calls[0]["length"] == ["5000"]
    assert "facets[fueltype][]" not in calls[0]
