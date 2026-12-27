"""Synthetic operator reports only. No network access or provider accounts."""

import io
import json
from datetime import UTC, datetime
from zipfile import ZipFile

import pytest

import direct
import market_reports as reports
from market_data import HOUR

T = reports.ms(datetime(2026, 1, 2, 15, tzinfo=UTC))
STEP = reports.STEP


def test_new_york_prices_and_reserve_units():
    header = b"Time Stamp,PTID,LBMP ($/MWHr)\n"
    assert reports.nyiso(
        header + b"01/02/2026 10:00:00,61761,-1.2\n01/02/2026 10:00:00,61844,3", "rt"
    ) == {T: {"NYC": -1.2}}
    assert reports.nyiso(header + b"01/02/2026 09:00,61761,0", "da") == {T: {"NYC": 0}}
    raw = (
        b"Time Stamp,Time Zone,PTID,10 Min Spinning Reserve ($/MWHr),"
        b"10 Min Non-Synchronous Reserve ($/MWHr),30 Min Operating Reserve ($/MWHr)\n"
        b"01/02/2026 10:00:00,EST,61761,0,,-0.1"
    )
    products = reports.nyiso(raw, "reserves")[T]
    assert [r["price"] for r in products] == [0, -0.1]
    assert all(r["mw"] is None for r in products)


def test_spring_gap_and_fall_repeat():
    repeat = datetime(2026, 11, 1, 1, 5)
    assert reports.eastern(repeat) is None
    assert reports.eastern(repeat, "EST") - reports.eastern(repeat, "EDT") == HOUR
    assert reports.eastern(datetime(2026, 3, 8, 2, 10)) is None


def test_matching_hour_and_rolling_commitment_exclusion():
    data = {
        "rt": {
            T - STEP: {"West": 0},
            T: {"West": 1},
            T + 3 * STEP: {"West": 2},
            T + 6 * STEP: {"West": 3},
        },
        "da": {T: {"West": 4}, T + HOUR: {"West": 5}},
        "reserves": {},
    }
    result = direct.snapshot("nyiso", "public", data, set(), T + 4 * STEP)
    assert result["rt"]["end"] == T
    assert result["da"]["values"] == {"West": 4}
    data["rt"][T + STEP] = {"West": -2}
    del data["da"][T + HOUR]
    result = direct.snapshot("nyiso", "public", data, set(), T + STEP)
    assert result["rt"]["values"] == {"West": -2}
    assert result["da"]["error"] and result["da"]["values"] is None


def zipped(text, name="report.csv"):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as z:
        z.writestr(name, text)
    return stream.getvalue()


def test_oasis_results_are_signed_and_do_not_double_count():
    raw = zipped(
        "MARKET_RUN_ID,INTERVALENDTIME_GMT,ANC_REGION,RESULT_TYPE,ANC_TYPE,MW\n"
        + "".join(
            "RTM,2026-01-02T15:00:00-00:00," + v + "\n"
            for v in [
                "AS_CAISO,AS_MW,NR,-2",
                "AS_CAISO,AS_BUY_MW,NR,20",
                "OTHER,AS_MW,SR,100",
                "AS_CAISO,AS_MW,SR,0",
            ]
        )
    )
    rows = reports.caiso(raw, "reserves")[T]
    assert [r["mw"] for r in rows] == [-2, 0]
    assert all(r["price"] is None for r in rows)
    with pytest.raises(ValueError):
        reports.caiso(zipped("error", "error.xml"), "rt")


@pytest.mark.parametrize("kind,run,column", [("da", "DAM", "MW"), ("rt", "RTM", "VALUE")])
def test_caiso_energy_only(kind, run, column):
    raw = zipped(
        f"MARKET_RUN_ID,INTERVALENDTIME_GMT,LMP_TYPE,NODE,{column}\n"
        f"{run},2026-01-02T15:00Z,LMP,TH_SP15_GEN-APND,-5\n"
        f"{run},2026-01-02T15:00Z,MCC,TH_SP15_GEN-APND,100"
    )
    assert reports.caiso(raw, kind) == {T: {"SP15": -5}}


def test_isone_archived_hour_and_offset_account_report():
    day = datetime(2026, 1, 2).date()
    assert reports.new_england_archive(b"D,4000,09:55:00,,,,13", "rt", day) == {
        T: {"Internal hub": 13}
    }
    assert reports.new_england_archive(b"D,01/02/2026,10,4000,,,0", "da", day) == {
        T: {"Internal hub": 0}
    }
    stamp = {"BeginDate": "2026-01-02T09:55:01-05:00"}
    doc = {
        "FiveMinLmps": {"FiveMinLmp": [{**stamp, "Location": {"@LocId": "4002"}, "LmpTotal": -1}]}
    }
    assert reports.new_england_api(doc, "rt") == {T: {"New Hampshire": -1}}
    row = {**stamp, "ReserveZoneId": 7000, "TmsrDesignatedMw": 0, "TmsrClearingPrice": 2}
    doc = {"FiveMinReservePrices": {"FiveMinReservePrice": row}}
    assert reports.new_england_api(doc, "reserves")[T] == [
        reports.reserve("Rest of system", "10 min spin", 0, 2)
    ]


def test_pjm_only_approved_hubs_and_dispatched_products(monkeypatch):
    monkeypatch.setenv("PJM_API_KEY", "dummy")

    def fake(url, header, secret):
        assert url.startswith(direct.PJM)
        assert header == "Ocp-Apim-Subscription-Key" and secret == "dummy" and secret not in url
        row = {"datetime_beginning_utc": "2026-01-02T14:55:00"}
        if "dispatched_reserves" in url:
            return {
                "items": [
                    {
                        **row,
                        "area": "RTO",
                        "reserve_type": "Sync",
                        "reserve_quantity": 10,
                        "reserve_requirement": 20,
                        "market_clearing_price": 0,
                    }
                ]
            }
        if "da_hrl_lmps" in url:
            row["datetime_beginning_utc"] = "2026-01-02T14:00:00Z"
        return {
            "items": [
                {**row, "pnode_id": i, "pnode_name": "Test", "total_lmp_rt": -1, "total_lmp_da": 0}
                for i in (51217, 99999)
            ]
        }

    monkeypatch.setattr(direct, "authorized", fake)

    def get(kind):
        return direct.fetch("pjm", kind, T, True)[T]

    assert get("rt") == {"Test": -1}
    assert get("da") == {"Test": 0}
    assert get("reserves") == [reports.reserve("RTO", "Sync", 10, 0, 20)]


@pytest.mark.parametrize("market", ["pjm", "nyiso", "isone", "caiso"])
def test_hosted_reports_require_explicit_permission(monkeypatch, market):
    monkeypatch.delenv("GRID_PUBLIC_REPORTS", raising=False)
    monkeypatch.setattr(direct, "instances", {})
    monkeypatch.setattr(direct, "fetch", lambda *args: pytest.fail("Restricted upstream request"))
    doc = json.loads(direct.get("api/direct/" + market, hosted=True))
    assert doc["access"] == "restricted"
    assert all(doc[k]["values"] is None for k in direct.KINDS)
    monkeypatch.setenv("GRID_PUBLIC_REPORTS", "caiso")
    assert direct.mode(market, True) == ("public" if market == "caiso" else "restricted")
    assert direct.mode("nyiso", False) == "public"


def test_hosted_does_not_use_local_credentials(monkeypatch):
    monkeypatch.setenv("GRID_PUBLIC_REPORTS", "pjm,isone")
    for k in ("PJM_API_KEY", "ISONE_API_USERNAME", "ISONE_API_PASSWORD"):
        monkeypatch.setenv(k, "private-test")
    calls = []

    def stub(market, kind, now, authenticated):
        calls.append((market, kind, authenticated))
        return {}

    monkeypatch.setattr(direct, "fetch", stub)
    monkeypatch.setattr(direct, "instances", {})
    for m, access in [("pjm", "restricted"), ("isone", "archive")]:
        assert direct.mode(m, False) == "account"
        response = direct.get("api/direct/" + m, hosted=True)
        assert b"private-test" not in response and json.loads(response)["access"] == access
    assert sorted(calls) == [("isone", k, False) for k in ("da", "rt")]


def test_report_failure_and_cache_isolation(monkeypatch):
    clock = [0]
    calls = []

    def stub(market, kind, now, authenticated):
        calls.append(kind)
        if kind == "reserves" or (kind == "rt" and clock[0]):
            raise ValueError("sensitive upstream response")
        return {T: {"Test": clock[0]}}

    monkeypatch.setattr(direct, "fetch", stub)
    monkeypatch.setattr(direct.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(direct.time, "time", lambda: T / 1000)
    client = direct.Direct("pjm", "account")
    first = client.get()
    assert first["reserves"]["error"] and not first["rt"]["error"]
    assert client.get() == first and len(calls) == 3
    clock[0] = 301
    second = client.get()
    assert second["da"]["values"] == {"Test": 301}
    assert second["rt"]["error"] and second["rt"]["values"] == {"Test": 0}
    assert "sensitive" not in json.dumps(second)
