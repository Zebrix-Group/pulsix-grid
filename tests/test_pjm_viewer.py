"""No credentials or live calls required."""

import io
import json
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse

import pytest

import direct
import pjm_viewer
from market_data import HOUR

FAKE = "dummy-local-subscription"
NOW = 500000 * HOUR


@pytest.fixture(autouse=True)
def local(monkeypatch):
    monkeypatch.setattr(direct, "instances", {})
    monkeypatch.setattr(direct.time, "time", lambda: NOW / 1000)
    monkeypatch.setenv("PJM_API_KEY", FAKE)


def sample(market, kind, now, authenticated):
    assert (market, authenticated) == ("pjm", True)
    return {NOW: [{"area": "RTO", "mw": 22}] if kind == "reserves" else {"Test hub": 0}}


def test_local_check_and_viewer_share_three_requests(monkeypatch, capsys):
    calls = []

    def fetch(*args):
        calls.append(args[1])
        return sample(*args)

    monkeypatch.setattr(direct, "fetch", fetch)
    monkeypatch.delenv("PJM_API_KEY")
    monkeypatch.setattr(pjm_viewer, "prompt_key", lambda: FAKE)
    assert pjm_viewer.verify() == 0
    out = capsys.readouterr().out
    assert out.count("UTC") == 3 and FAKE not in out and "Test hub" not in out
    private = direct.get("api/direct/pjm", hosted=False)
    assert json.loads(private)["rt"]["values"] == {"Test hub": 0}
    assert FAKE.encode() not in private
    public = json.loads(direct.get("api/direct/pjm", hosted=True))
    assert public["access"] == "restricted" and not public["rt"]["values"]
    assert sorted(calls) == sorted(direct.KINDS)


@pytest.mark.parametrize("code", [401, 403, 429, 503])
def test_error_messages_hide_upstream_details(monkeypatch, capsys, code):
    def fail(market, kind, *args):
        if kind == "rt":
            raise HTTPError(
                "https://example.invalid/" + FAKE, code, FAKE, {}, io.BytesIO(FAKE.encode())
            )
        return sample(market, kind, *args)

    monkeypatch.setattr(direct, "fetch", fail)
    assert pjm_viewer.verify() == 1
    data = direct.get("api/direct/pjm", hosted=False)
    out = capsys.readouterr().out
    assert FAKE not in out and FAKE.encode() not in data
    assert str(code) in out and str(code) in json.loads(data)["rt"]["issue"]
    assert not json.loads(data)["da"]["error"]


def test_rejected_access_removes_earlier_values(monkeypatch):
    client = direct.Direct("pjm", "account")
    monkeypatch.setattr(direct, "fetch", sample)
    assert client.get()["rt"]["values"]
    client.next = 0

    def reject(*args):
        raise HTTPError("https://example.invalid", 403, "denied", {}, io.BytesIO())

    monkeypatch.setattr(direct, "fetch", reject)
    assert all(client.get()[k]["values"] is None for k in direct.KINDS)


def test_empty_or_invalid_response_is_not_verified(monkeypatch, capsys):
    def incomplete(market, kind, *args):
        if kind == "da":
            return {}
        raise ValueError(FAKE)

    monkeypatch.setattr(direct, "fetch", incomplete)
    assert pjm_viewer.verify() == 1
    out = capsys.readouterr().out
    assert "No matching PJM interval" in out and "parse" in out and FAKE not in out


def test_missing_key_no_network(monkeypatch):
    monkeypatch.delenv("PJM_API_KEY")
    monkeypatch.setattr(pjm_viewer, "prompt_key", lambda: "")
    monkeypatch.setattr(direct, "fetch", lambda *a: pytest.fail("No key"))
    assert pjm_viewer.verify() == 2


@pytest.mark.parametrize(
    "flag,expected",
    [(False, False), ("1", True), (0, False), ("true", True), (None, None), ("unknown", None)],
)
def test_shortage_is_reported_only_from_operator_flag(flag, expected):
    row = {
        "datetime_beginning_utc": "2026-12-17T12:00:00Z",
        "area": "PJM_RTO",
        "reserve_type": "SR",
        "reserve_requirement": 500,
        "reserve_quantity": 100,
        "market_clearing_price": 0,
        "shortage_indicator": flag,
    }
    result = direct.reports.pjm({"items": [row]}, "reserves")
    item = next(iter(result.values()))[0]
    assert item.get("shortagePricing") is expected
    assert item["price"] == 0
    assert ("shortagePricing" in item) == (expected is not None)


@pytest.mark.parametrize("problem", ["disjoint", "late_rt", "late_reserves"])
def test_check_rejects_stale_or_unmatched_feeds(monkeypatch, capsys, problem):
    def fetch(market, kind, now, authenticated):
        result = sample(market, kind, now, authenticated)
        if problem == "disjoint" and kind == "da":
            return {now: {"Other hub": 20}}
        if problem == "late_" + kind:
            return {now - 1200000: result[now]}
        return result

    monkeypatch.setattr(direct, "fetch", fetch)
    assert pjm_viewer.verify() == 1
    message = capsys.readouterr().out
    assert ("Matched price hubs - 0" if problem == "disjoint" else "delayed") in message


def test_use_header_and_only_filter_current_day_ahead(monkeypatch):
    requests = []

    def stub(req, timeout):
        requests.append(req)
        return io.BytesIO(b'{"items":[]}')

    monkeypatch.setattr(direct, "urlopen", stub)
    for kind in direct.KINDS:
        direct.fetch("pjm", kind, NOW, True)
    for kind, req in zip(direct.KINDS, requests, strict=True):
        assert FAKE not in req.full_url and req.full_url.startswith(direct.PJM)
        assert FAKE in req.unredirected_hdrs.values() and FAKE not in req.headers.values()
        query = parse_qs(urlparse(req.full_url).query)
        assert query["sort"] == ["datetime_beginning_ept"]
        assert "datetime_beginning_ept" in query
        assert "datetime_beginning_utc" in query["fields"][0].split(",")
        assert query.get("row_is_current") == (["TRUE"] if kind == "da" else None)
        assert ("pnode_id" in query) == (kind != "reserves")
        assert ("shortage_indicator" in query["fields"][0]) == (kind == "reserves")
