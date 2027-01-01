"""Synthetic ISO Express responses. Never use real credentials or provider data in tests."""

import io
import json
from urllib.error import HTTPError

import pytest

import direct
import isone_viewer
from market_data import HOUR

NOW = 500000 * HOUR


@pytest.fixture(autouse=True)
def private(monkeypatch):
    monkeypatch.setenv("ISONE_API_USERNAME", "sample-user")
    monkeypatch.setenv("ISONE_API_PASSWORD", "dummy-secret")
    monkeypatch.setattr(direct, "instances", {})
    monkeypatch.setattr(direct.time, "time", lambda: NOW / 1000)


def sample(market, kind, now, authenticated):
    assert market == "isone" and authenticated
    zones = direct.reports.NE_ZONES.values()
    areas = direct.reports.NE_RESERVES.values()
    if kind == "reserves":
        return {
            now: [
                direct.reports.reserve(area, product, mw=0, price=0)
                for area in areas
                for product in ("10 min spin", "10 min non-spin", "30 min operating")
            ]
        }
    return {now: dict.fromkeys(zones, -2)}


def test_account_reused_and_never_served_by_hosted_viewer(monkeypatch, capsys):
    calls = []

    def read(*args):
        calls.append(args[1])
        return sample(*args)

    monkeypatch.setattr(direct, "fetch", read)
    monkeypatch.setenv("GRID_PUBLIC_REPORTS", "caiso")
    assert isone_viewer.verify() == 0
    result = capsys.readouterr().out
    assert "9 of 9" in result and "12 of 12" in result and "4 of 4" in result
    local = direct.get("api/direct/isone", hosted=False)
    public = direct.get("api/direct/isone", hosted=True)
    assert json.loads(local)["access"] == "account"
    assert json.loads(public)["access"] == "restricted"
    assert sorted(calls) == sorted(direct.KINDS)
    for secret in ("dummy-secret", "sample-user"):
        assert secret not in result and secret.encode() not in local + public


def test_authentication_and_live_rows(monkeypatch):
    requests = []
    stamp = {"BeginDate": "2026-01-02T09:55:00-05:00"}

    def api(req, timeout):
        requests.append(req)
        if "reserveprice" in req.full_url:
            key = "FiveMinReservePrice"
            rows = [
                {
                    **stamp,
                    "ReserveZoneId": "7000",
                    "TmsrClearingPrice": 0,
                    "TmnsrDesignatedMw": 35,
                    "TmorClearingPrice": "",
                    "TmorDesignatedMw": "",
                }
            ]
        else:
            key = "FiveMinLmp"
            rows = [{**stamp, "Location": {"@LocId": 4000}, "LmpTotal": -5}]
        return io.BytesIO(json.dumps({key + "s": {key: rows}}).encode())

    monkeypatch.setattr(direct, "urlopen", api)
    rt = direct.fetch("isone", "rt", NOW, True)
    reserves = direct.fetch("isone", "reserves", NOW, True)
    assert rt.keys() == reserves.keys()
    assert list(rt.values()) == [{"Internal hub": -5}]
    assert next(iter(reserves.values())) == [
        direct.reports.reserve("Rest of system", "10 min spin", price=0),
        direct.reports.reserve("Rest of system", "10 min non-spin", mw=35),
    ]
    assert [req.full_url for req in requests] == [
        direct.ISO + "fiveminutelmp/prelim/current/all",
        direct.ISO + "fiveminutereserveprice/prelim/current",
    ]
    for req in requests:
        assert req.unredirected_hdrs["Authorization"].startswith("Basic ")
        assert "Authorization" not in req.headers


@pytest.mark.parametrize("code", [401, 403, 429])
def test_rejected_login_does_not_resubmit_password(monkeypatch, code):
    client = direct.Direct("isone", "account")
    monkeypatch.setattr(direct, "fetch", sample)
    assert client.get()["rt"]["values"]
    client.next = 0
    calls = []

    def reject(*args):
        if args[1] == "da":
            return sample(*args)
        calls.append(args[1])
        raise HTTPError("https://example.invalid", code, "dummy-secret", {}, io.BytesIO())

    monkeypatch.setattr(direct, "fetch", reject)
    result = client.get()
    assert not result["da"]["error"]
    assert result.get("loginRejected", False) == (code == 401)
    assert "Skipped" in result["reserves"]["issue"]
    assert "dummy-secret" not in json.dumps(result)
    for kind in ("rt", "reserves"):
        assert str(code) in result[kind]["issue"]
        if code != 429:
            assert not result[kind]["values"]
    if code == 401:
        monkeypatch.setattr(direct.time, "monotonic", lambda: 10**15)
        paused = client.get()
        assert "paused" in paused["rt"]["issue"]
        assert not paused["da"]["error"]
    assert calls == ["rt"]


def test_reserve_rejection_clears_private_prices_and_preserves_day_ahead(monkeypatch, capsys):
    def reject(market, kind, now, authenticated):
        if kind == "reserves":
            raise HTTPError("https://example.invalid", 401, "dummy-secret", {}, io.BytesIO())
        return sample(market, kind, now, authenticated)

    monkeypatch.setattr(direct, "fetch", reject)
    assert isone_viewer.verify() == 1
    result = json.loads(direct.get("api/direct/isone", hosted=False))
    assert result["loginRejected"]
    assert not result["rt"]["values"] and not result["reserves"]["values"]
    assert result["da"]["values"] and "cleared" in result["rt"]["issue"]
    assert "sign-in paused" in capsys.readouterr().out


@pytest.mark.parametrize("failure", ["late", "missing", "partial", "parse"])
def test_check_rejects_incomplete_results(monkeypatch, failure, capsys):
    def read(*args):
        result = sample(*args)
        if args[1] == "reserves":
            if failure == "late":
                return {NOW - 1200000: result[NOW]}
            if failure == "missing":
                return {}
            if failure == "parse":
                raise ValueError("dummy-secret")
            result[NOW][0]["price"] = None
        return result

    monkeypatch.setattr(direct, "fetch", read)
    assert isone_viewer.verify() == 1
    assert "dummy-secret" not in capsys.readouterr().out


def test_check_never_uses_archive_as_proof(monkeypatch):
    monkeypatch.delenv("ISONE_API_PASSWORD")
    monkeypatch.setattr(direct, "fetch", lambda *args: pytest.fail("Missing credentials"))
    assert isone_viewer.verify() == 2
