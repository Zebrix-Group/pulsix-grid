import io
from zipfile import ZipFile

import pytest

import eia
from research import archive, engine, regions
from research.engine import HOUR
from research.export import records
from research.local import LocalStore

NOW = 500000 * HOUR


def batch(region, hour=NOW):
    codes = eia.AREAS[region]
    points = regions.sites(region)
    assert len(points) == 7
    gen = {
        (code, k): {hour - i * HOUR: 10 for i in range(17, 53)}
        for code in codes
        for k in regions.streams(region).values()
    }
    balance = {
        (code, k): {hour - i * HOUR: 100 for i in range(-4, 53)}
        for code in codes
        for k in ["D", "DF"]
    }
    obs = {
        s: [(hour - i * HOUR, 9, 10, 11) for i in range(53)] for s in regions.PAIRS[region].values()
    }
    wx = {n: dict(updated=hour, **{k: [1, 2, 3, 4] for k in engine.FACTORS}) for n in points}
    return regions.prepare(region, gen, balance, obs, wx, {hour + 2 * HOUR: (22, 33)}, hour, hour)


@pytest.mark.parametrize("region", regions.PAIRS)
def test_hourly(region):
    _, rec = batch(region)
    assert rec["ends"] == [NOW + i * HOUR for i in (2, 3, 4)]
    assert rec["cutoff"] == NOW - 17 * HOUR
    assert rec["weather"]["future"]["temperature"] == [9] * 17 + [1, 2, 3, 4]
    assert len(rec["weather"]["past"]["windSpeed"]) == 36
    assert rec["iso"][0]["demand"] == 100 * len(eia.AREAS[region])
    assert "charge" not in rec["inputs"]
    assert rec["inputs"]["total"][-1] == 10 * len(regions.streams(region)) * len(eia.AREAS[region])
    if region in regions.RENEWABLES:
        assert rec["iso"][0]["solar"] == 33 and rec["iso"][1]["solar"] is None
    else:
        assert set(rec["iso"][0]) == {"demand"}


def test_both_spp_authorities_and_signed_storage():
    east, west = eia.AREAS["spp"]
    gen = {(c, k): {NOW: 10} for c in [east, west] for k in regions.streams("spp").values()}
    gen[east, "BAT"] = {NOW: 4}
    gen[west, "BAT"] = {NOW: -2}
    row = regions.hourly("spp", gen, {}, NOW)[NOW]
    assert row["charge"] == 2 and row["discharge"] == 4
    assert row["total"] == 20 * len(regions.streams("spp"))
    assert "demand" not in row
    del gen[west, "SUN"]
    assert not regions.hourly("spp", gen, {}, NOW)


def test_california_hub_coverage():
    data = io.BytesIO()
    header = "TRADING_HUB,MARKET_RUN_ID,XML_DATA_ITEM,INTERVALENDTIME_GMT,INTERVALSTARTTIME_GMT,RENEWABLE_TYPE,MW\n"
    with ZipFile(data, "w") as z:
        rows = "".join(
            f"{hub},DAM,RENEW_FCST_DA_MW,2026-01-01T01:00Z,2026-01-01T00:00Z,{fuel},5\n"
            for hub in ["NP15", "SP15", "ZP26", "AVA_NP15"]
            for fuel in ["Solar", "Wind"]
            if (hub, fuel) != ("SP15", "Solar")
        )
        z.writestr("data.csv", header + rows)
    assert list(regions.california(data.getvalue()).values()) == [(15, None)]


def test_region_archive(monkeypatch, tmp_path):
    store = LocalStore(tmp_path)

    def predict(model, record):
        return [
            {
                "end": t,
                "iso": record["iso"][i],
                "models": {n: {"solar": 8, "demand": 95} for n in ("chronos", "weather", "hold")},
            }
            for i, t in enumerate(record["ends"])
        ]

    monkeypatch.setattr(archive, "predict", predict)
    for hour in (NOW, NOW, NOW + 27 * HOUR):
        monkeypatch.setattr(archive, "clock", lambda hour=hour: hour + 1000)
        archive.run(store, None, batch("pjm", hour))
    public = store.read("public/pjm.json")
    assert len(public["recent"]) == 1 and public["market"] == "PJM"
    assert len(public["board"]["solar"]) == 3
    assert len(public["board"]["demand"]) == 4
    assert public["board"]["solar"][0]["mae"] == 2
    assert not store.read("public/ercot.json")
    csv = list(
        records(store.read(archive.key("comparisons", NOW, "pjm-v1").replace(".json", "-1.json")))
    )
    assert csv[0]["iso"] is None and csv[1]["iso"] == 100 and csv[1]["iso_error"] == 0
    assert csv[0]["market"] == "PJM"
    assert engine.leaderboard(public["recent"], ["charge"], [])["charge"][0]["n"] == 0
