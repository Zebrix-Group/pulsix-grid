"""Read a verified local Neo4j catalog. Export only public map references and counts."""

import argparse
import json
import math
import re
from pathlib import Path

POINTER = """
MATCH (s:GridStage {name:'pulsix-local-v1'})
MATCH (v:GridRelease {releaseKey:s.active, status:'verified', scope:'US'})
RETURN v.releaseKey AS release
"""
PROFILES = """
MATCH (p:GridRecord:UtilityStateProfile {releaseKey:$release})
      <-[:HAS_PROFILE]-(u:GridRecord:GridUtility {releaseKey:$release})
RETURN p.gridId AS profile, p.name AS name,
       count { (u)-[:HAS_PUBLISHED_TARIFF]->(:PublishedTariff {releaseKey:$release}) } AS rates,
       count { (p)-[:REPORTED_ACTIVITY]->(:ProgramEvidence {releaseKey:$release}) } AS programs
"""
REPORTS = """
MATCH (a:GridRecord:PowerPlant {releaseKey:$release})
      -[:HAS_CONNECTION_REPORT]->(r:GridRecord:SystemConnectionReport {releaseKey:$release})
      -[:OWNER_PROFILE]->(p:GridRecord:UtilityStateProfile {releaseKey:$release})
RETURN a.eiaId AS plant, p.gridId AS profile, r.voltageKV AS kv
"""


def require(condition):
    if not condition:
        raise ValueError("Invalid or incomplete Grid graph")


def project(tx):
    def pointer():
        return tx.run(POINTER).single(strict=True)["release"]

    release = pointer()
    profiles, reports = {}, {}
    for row in tx.run(PROFILES, release=release):
        key = row["profile"]
        require(key not in profiles)
        profiles[key] = [row["name"], row["rates"], row["programs"]]
    for row in tx.run(REPORTS, release=release):
        key = row["plant"]
        require(key not in reports)
        reports[key] = [row["profile"], row["kv"]]
    require(pointer() == release)
    return encode({"version": 1, "release": release, "profiles": profiles, "reports": reports})


def encode(value):
    require(type(value) is dict and type(value.get("version")) is int)
    require(set(value) == {"version", "release", "profiles", "reports"} and value["version"] == 1)
    require(isinstance(value["release"], str))
    require(re.fullmatch(r"US-[0-9a-f]{64}", value["release"]))
    profiles, reports = value["profiles"], value["reports"]
    require(type(profiles) is dict and type(reports) is dict)
    require(0 < len(profiles) <= 10000 and 0 < len(reports) <= 100000)
    for key, fields in profiles.items():
        require(re.fullmatch(r"[1-9]\d{0,8}-[A-Z]{2}", key) and type(fields) is list)
        name, rates, programs = fields
        require(isinstance(name, str) and 0 < len(name) < 256)
        require(all(type(n) is int and 0 <= n < 100000 for n in (rates, programs)))
    for key, fields in reports.items():
        require(re.fullmatch(r"[1-9]\d{0,8}", key) and type(fields) is list)
        profile, kv = fields
        require(profile in profiles)
        require(kv is None or (type(kv) in (int, float) and math.isfinite(kv) and 0 <= kv < 2000))
    return json.dumps(value, separators=(",", ":"), sort_keys=True, allow_nan=False).encode()


def main():
    from neo4j import READ_ACCESS, GraphDatabase

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--password-file", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    with (
        GraphDatabase.driver(
            "bolt://127.0.0.1:19768", auth=("neo4j", args.password_file.read_text().strip())
        ) as driver,
        driver.session(database="neo4j", default_access_mode=READ_ACCESS) as session,
    ):
        body = session.execute_read(project)
    # Never replace another release or an operator-supplied input.
    with args.output.open("xb") as file:
        file.write(body)


if __name__ == "__main__":
    main()
