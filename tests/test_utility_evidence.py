import json

import duckdb
import pytest
import shapely as sh

import hosted
import server
import utilities
from utility_supplements import schedule, wires


def test_only_public_profile_payloads():
    for kind in ("rates", "wires"):
        path = f"data/utility-{kind}.json"
        assert hosted.allowed(path)
        assert server.public_path("/" + path).name == f"utility-{kind}.json.gz"
        for raw in (path + ".gz", f"data/{kind}.parquet", "data/usurdb.json.gz"):
            assert not hosted.allowed(raw)
            assert server.public_path("/" + raw) is None


def test_rate_scope_and_charges():
    period = {"energyRateTiers": [{"unit": "kWh", "rate": 0.072}]}
    sample = {
        "eiaId": 1,
        "approved": True,
        "_id": {"$oid": "a" * 24},
        "rateName": "Example",
        "effectiveDate": {"$date": "2025-01-01T00:00:00Z"},
        "fixedChargeFirstMeter": 0,
        "fixedChargeUnits": "$/month",
        "energyRateStrux": [period],
    }
    rate = schedule(sample, {1})
    assert rate["fixed"] == 0 and rate["base"] == 0.072
    for delta in [
        {"eiaId": 2},
        {"approved": False},
        {"endDate": {"$date": "2026-01-01"}},
        {"effectiveDate": {"$date": "2027-01-01"}},
        {"effectiveDate": None},
        {"effectiveDate": {"$date": "2025-02-31"}},
        {"_id": {"$oid": "../"}},
    ]:
        assert schedule(sample | delta, {1}) is None
    for periods in [
        [period, period],
        [{"energyRateTiers": [{"unit": "kWh", "rate": 0.12, "max": 300}]}],
        [{"energyRateTiers": period["energyRateTiers"] * 2}],
        [{"energyRateTiers": None}],
    ]:
        row = schedule(sample | {"energyRateStrux": periods, "fixedChargeUnits": "$/day"}, {1})
        assert row["base"] is None and row["fixed"] is None


def test_austin_polygon(tmp_path, monkeypatch):
    monkeypatch.setattr(utilities, "CACHE", tmp_path)
    p = {"name": "Austin Energy", "counties": [0]}

    def apply(shape):
        (tmp_path / "austin-energy.geojson").write_text(
            json.dumps({"features": [{"geometry": sh.geometry.mapping(shape)}]})
        )
        utilities.city_area(
            {"1015-TX": p}, [{"geometry": sh.geometry.mapping(sh.box(-98, 30, -97, 31))}]
        )

    apply(sh.box(-97.8, 30.2, -97.7, 30.4))
    assert p["territory"]["type"] == "Polygon"
    for wrong in [
        sh.box(-97.8, 30.2, -97.6, 30.7),
        sh.box(-98, 30, -97.9, 31),
        sh.box(-99, 30, -97.7, 31),
    ]:
        with pytest.raises(ValueError, match="Austin"):
            apply(wrong)


def test_ferc_joins_and_revisions(tmp_path):
    with duckdb.connect() as db:

        def parquet(name, columns, rows):
            db.execute(f"CREATE TABLE test AS SELECT * FROM (VALUES {rows}) AS t({columns})")
            db.table("test").write_parquet(str(tmp_path / (name + ".parquet")))
            db.execute("DROP TABLE test")

        parquet(
            "core_pudl__assn_eia_pudl_utilities",
            "utility_id_pudl,utility_id_eia",
            "(1,10),(2,20),(2,30),(3,40),(4,40)",
        )
        parquet(
            "transmission_lines_sched422",
            "utility_id_pudl,utility_id_ferc1_xbrl,utility_name_ferc1,report_year,start_point,end_point,operating_voltage_kv",
            """
        (1,'A','A',2025,'North','East',138),(1,'A','A',2024,'South','East',138),
        (2,'B','B',2025,'North','South',69),(3,'C','C',2025,'East','West',230),
        (4,'D','D',2025,'East','South',115)""",
        )
        parquet(
            "substations_426_duration",
            "entity_id,start_date,end_date,publication_time,filing_name,substation_name_and_location",
            """
        ('A','2025-01-01','2025-12-31',1,'old','First'),
        ('A','2025-01-01','2025-12-31',2,'new','Updated'),
        ('A','2025-10-01','2025-12-31',3,'quarter','Quarterly')""",
        )
    assert wires(tmp_path, {10, 20, 30, 40}) == {
        10: {
            "code": "A",
            "respondent": "A",
            "stations": ["Updated"],
            "lines": [["North", "East", 138]],
        }
    }
