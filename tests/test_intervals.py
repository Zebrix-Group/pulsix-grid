from datetime import date

import pytest

import readings
from forecast import stamp
from research import account_mix, archive, engine
from research import intervals as feeds
from research.engine import HOUR, STEP
from research.local import LocalStore

T = stamp("2026-11-01T10:00:00Z")


def test_utc_fixed_est_and_storage_sign():
    items = [
        {
            "INTERVALEST": "2026-11-01 05:00:00 AM",
            "CATEGORY": fuel,
            "ACT": -5 if fuel == "Battery Storage" else 2,
        }
        for fuel in [*feeds.MISO, "Imports"]
    ]
    r = feeds.midcontinent({"Fuel": {"Type": items}})[T + STEP]
    assert r["total"] == 12 and r["charge"] == 5 and r["discharge"] == 0
    assert not feeds.midcontinent({"Fuel": {"Type": items[1:]}})


def test_spp_two_balancing_authorities_complete_only():
    rows = [
        {
            "BAA": name,
            "GMT MKT Interval": "2026-11-01T10:00:00Z",
            **{k + s: 1 for k in feeds.SPP for s in (" Market", " Self")},
        }
        for name in ("SPP", "SWPW")
    ]
    assert not feeds.plains(rows[:1])
    assert feeds.plains(rows)[T + STEP]["total"] == 40
    rows[0]["Solar Self"] = ""
    assert not feeds.plains(rows)


def test_california_fold_and_gap():
    rows = [
        {"Time": f"{h:02}:{m:02}", **dict.fromkeys(readings.CA, 1)}
        for h in [0, 1, 1, 2]
        for m in range(0, 60, 5)
    ]
    result = readings.california(rows, date(2026, 11, 1))
    assert len(result) == 48 and result[T]["hydro"] == 2
    del rows[2]
    with pytest.raises(ValueError):
        readings.california(rows, date(2026, 11, 1))


def test_new_york_keeps_dual_fuel_and_fold():
    data = [
        {
            "Time Stamp": "11/01/2026 01:00:00",
            "Time Zone": zone,
            "Fuel Category": fuel,
            "Gen MW": "2",
        }
        for zone in ["EST", "EDT"]
        for fuel in feeds.NY
    ]
    result = feeds.new_york(data)
    assert max(result) - min(result) == HOUR
    assert all(r["dual"] == 2 and "solar" not in r and r["total"] == 14 for r in result.values())


def test_series_ignores_future_and_stale(tmp_path, monkeypatch):
    store = LocalStore(tmp_path)
    monkeypatch.setattr(feeds, "fetch", lambda *_: {T: {"total": 1}, T + STEP: {"total": 5}})
    assert list(feeds.series("miso", store, T)) == [T]
    with pytest.raises(ValueError):
        feeds.series("miso", store, T + HOUR)
    with pytest.raises(ValueError):
        feeds.series("pjm", store, T)


def test_no_partial_5m_comparisons(tmp_path):
    store = LocalStore(tmp_path)
    x = {"end": T, "models": {"chronos": {"wind": 5}}}
    old = {
        "hour": T - 2 * HOUR,
        "issued": T - 2 * HOUR + 1,
        "cutoff": T - 2 * HOUR,
        "targets": [x],
        "isoUpdated": None,
    }
    issue = {
        "version": "miso-5m-v1",
        "market": "MISO",
        "sampleMinutes": 5,
        "targets": [],
        "hour": T,
        "cutoff": T,
        "readAt": T + 1,
        "fuelUpdated": T,
    }
    samples = {T - i * STEP: {"wind": i} for i in range(11)}
    archive.update(store, [old], samples, issue)
    assert "actual" not in x
    samples[T - 11 * STEP] = {"wind": 11}
    archive.update(store, [old], samples, issue)
    assert x["actual"]["wind"] == 5.5 and not store.read(archive.key("actuals", T, "miso-v1"))
    assert engine.actual(samples, T, T, ["wind", "solar"]) is None


def test_private_adapters_no_public_feed():
    pjm = {
        "totalRows": 1,
        "items": [{"datetime_beginning_utc": "2026-11-01T10:00:00", "fuel_type": "Wind", "mw": 20}],
    }
    assert account_mix.decode("pjm", pjm, T + HOUR) == {T: {"Wind": 20}}
    assert not account_mix.decode("pjm", pjm, T)
    pjm["totalRows"] = 2
    with pytest.raises(ValueError):
        account_mix.decode("pjm", pjm, T)
    ne = {
        "GenFuelMixes": {
            "GenFuelMix": [
                {
                    "BeginDate": "2026-11-01T05:00:00-05:00",
                    "FuelCategory": "Batteries",
                    "GenMw": -10,
                }
            ]
        }
    }
    assert account_mix.decode("isone", ne, T) == {T: {"Batteries": -10}}
    assert not {"pjm", "isone"} & set(feeds.FIVE_MINUTE)
