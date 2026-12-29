"""Separate public profile supplements. No meter data or live lookups."""

import datetime as dt
import gzip
import json
import re
from collections import defaultdict
from pathlib import Path

import duckdb
import ijson

import utility_ownership

PUDL = "https://s3.us-west-2.amazonaws.com/pudl.catalyst.coop/stable/"
SOURCES = {
    **utility_ownership.SOURCES,
    "transmission_lines_sched422.parquet": (
        PUDL + "out_ferc1__yearly_transmission_lines_sched422.parquet",
        "7d2049158ea27648ddab456d1245a7b9639cb27a3d378610293d2a0336efcb0d",
    ),
    "substations_426_duration.parquet": (
        PUDL + "ferc1_xbrl/substations_426_duration.parquet",
        "a61d94f11f115837783afb3316d33bffad92f5daf5515e9f002df7fdaef8cbea",
    ),
    "core_pudl__assn_eia_pudl_utilities.parquet": (
        PUDL + "core_pudl__assn_eia_pudl_utilities.parquet",
        "cd705ac4a32d2043dd29030b32c2ea016d33891a6ee3c52b8bf3a24f6e8947be",
    ),
    "usurdb.json.gz": (
        "https://openei.org/apps/USURDB/download/usurdb.json.gz",
        "419b2a89cb81e2f84f66c37b7ceea642d36ffd3bd1b3b0d7469f0455511f82de",
    ),
}
AS_OF = "2026-12-28"


def energy_periods(periods):
    # Preserve source order. Never flatten a seasonal, time-of-use or block plan.
    if not periods:
        return None
    result = []
    for period in periods:
        tiers = period.get("energyRateTiers")
        if not tiers:
            return None
        values = []
        for i, t in enumerate(tiers):
            upper = t.get("max")
            amount = t.get("rate")
            if t.get("unit") != "kWh" or type(amount) not in (float, int):
                return None
            if upper is not None and (type(upper) not in (float, int) or upper <= 0):
                return None
            if (upper is None and i < len(tiers) - 1) or (
                i and upper is not None and upper <= values[-1][0]
            ):
                return None
            values.append([upper, amount])
        result.append(values)
    return result


def schedule(r, ids):
    # A source record is a dated reference, never evidence of present enrollment.
    uid = r.get("eiaId")
    key = r.get("_id")
    date = r.get("effectiveDate")
    if not isinstance(key, dict) or not isinstance(date, dict):
        return None
    label = key.get("$oid")
    start = date.get("$date")
    if not isinstance(start, str) or not isinstance(label, str):
        return None
    try:
        start = dt.date.fromisoformat(start[:10]).isoformat()
    except ValueError:
        return None
    if (
        uid not in ids
        or r.get("approved") is not True
        or r.get("endDate")
        or not start
        or start > AS_OF
        or not re.fullmatch("[a-f0-9]{24}", label)
        or not r.get("rateName")
    ):
        return None
    fixed = r.get("fixedChargeFirstMeter")
    unit = r.get("fixedChargeUnits")
    # Only show the simple energy component when it is uniform, with no tiers.
    energy = None
    periods = r.get("energyRateStrux") or []
    if len(periods) == 1:
        tiers = periods[0].get("energyRateTiers") or []
        if len(tiers) == 1 and tiers[0].get("unit") == "kWh" and not tiers[0].get("max"):
            energy = tiers[0].get("rate")
    return {
        "id": label,
        "start": start,
        "name": r["rateName"],
        "provider": r.get("utilityName"),
        "sector": r.get("sector"),
        "service": r.get("serviceType"),
        "fixed": fixed if unit == "$/month" and type(fixed) in (int, float) else None,
        "periods": energy_periods(periods) if energy is None else None,
        "base": energy if type(energy) in (int, float) else None,
    }


def rates(cache, ids):
    out = defaultdict(list)
    with gzip.open(cache / "usurdb.json.gz") as f:
        for record in ijson.items(f, "item", use_float=True):
            if row := schedule(record, ids):
                out[record["eiaId"]].append(row)
    for group in out.values():
        group.sort(key=lambda row: row["start"], reverse=True)
    return out


def wires(cache, ids):
    # Only unambiguous EIA / PUDL links. Oncor has no match in this bridge.
    out = {}
    with duckdb.connect(config={"threads": 2}) as db:
        db.read_parquet(str(cache / "core_pudl__assn_eia_pudl_utilities.parquet")).create_view(
            "bridge"
        )
        db.read_parquet(str(cache / "transmission_lines_sched422.parquet")).create_view("lines")
        db.read_parquet(str(cache / "substations_426_duration.parquet")).create_view("stations")
        pairs = db.execute("""
    WITH one_eia AS (
      SELECT utility_id_pudl, min(utility_id_eia) AS eia FROM bridge
      GROUP BY 1 HAVING count(DISTINCT utility_id_eia)=1
    ), respondents AS (
      SELECT DISTINCT utility_id_pudl, utility_id_ferc1_xbrl AS code, utility_name_ferc1 AS respondent
      FROM lines WHERE report_year=2025 AND utility_id_ferc1_xbrl IS NOT NULL
    )
    SELECT code,respondent, CASE WHEN code='C001486' AND respondent='Oncor Electric Delivery Company LLC' THEN 44372 ELSE eia END AS uid
    FROM respondents LEFT JOIN one_eia USING(utility_id_pudl)
    QUALIFY count(*) OVER(PARTITION BY code)=1 AND count(*) OVER(PARTITION BY uid)=1
    ORDER BY code
  """).fetchall()
        by_code = {code: uid for code, name, uid in pairs if uid in ids}
        for code, name, uid in pairs:
            if uid in ids:
                out[uid] = {"code": code, "respondent": name, "lines": [], "stations": []}
        for code, a, b, kv in db.execute("""
    SELECT utility_id_ferc1_xbrl,start_point,end_point,operating_voltage_kv FROM lines
    WHERE report_year=2025 AND start_point IS NOT NULL AND end_point IS NOT NULL
      AND operating_voltage_kv>0 ORDER BY 1,2,3,4
  """).fetchall():
            if code in by_code:
                out[by_code[code]]["lines"].append([a, b, kv])
        # The latest filing supersedes earlier submissions. Rows may describe equipment
        # at the same facility, so retain row labels without counting distinct sites.
        for code, name in db.execute("""
    WITH filings AS (
      SELECT *,dense_rank() OVER(PARTITION BY entity_id ORDER BY publication_time DESC,filing_name DESC) AS version
      FROM stations WHERE end_date='2025-12-31' AND start_date='2025-01-01'
    )
    SELECT entity_id,substation_name_and_location FROM filings
    WHERE version=1 AND substation_name_and_location IS NOT NULL
    ORDER BY 1,2
  """).fetchall():
            if code in by_code:
                out[by_code[code]]["stations"].append(name)
    return {uid: r for uid, r in out.items() if r["lines"] or r["stations"]}


def build_supplements(cache, directory):
    ids = {p["id"] for p in directory.values()}
    for key, rows in [("rates", rates(cache, ids)), ("wires", wires(cache, ids))]:
        if key == "wires":
            utility_ownership.attach(cache, directory, rows)
        data = {"asOf": AS_OF, "byId": rows}
        blob = gzip.compress(
            json.dumps(data, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
        if not rows or len(blob) > 4200000:
            raise ValueError(f"Check {key} coverage and size")
        Path(f".cache/utility-{key}.json.gz").write_bytes(blob)
        print(key, len(rows), len(blob))
