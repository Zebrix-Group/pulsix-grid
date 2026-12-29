"""Nameplate capacity by reported fuel for each plant, used to estimate output."""

import gzip
import hashlib
import json
from collections import defaultdict
from pathlib import Path
from urllib.request import urlopen

import duckdb

SOURCE = (
    "https://s3.us-west-2.amazonaws.com/pudl.catalyst.coop/stable/"
    "core_eia860m__changelog_generators.parquet"
)
SHA = "138677b571df32873cf5d76e571199dc71047bc6ef40390d31487a8d915dfa77"
CACHE = Path(".cache/utilities-source")
OUT = Path(".cache/plant-fuels.json.gz")

# EIA-860M technologies in the fuel categories of the EIA-930 hourly report.
TECHNOLOGIES = {
    "Conventional Steam Coal": "COL",
    "Coal Integrated Gasification Combined Cycle": "COL",
    "Natural Gas Fired Combined Cycle": "NG",
    "Natural Gas Fired Combustion Turbine": "NG",
    "Natural Gas Steam Turbine": "NG",
    "Natural Gas Internal Combustion Engine": "NG",
    "Other Natural Gas": "NG",
    "Nuclear": "NUC",
    "Petroleum Liquids": "OIL",
    "Petroleum Coke": "OIL",
    "Conventional Hydroelectric": "WAT",
    "Hydroelectric Pumped Storage": "PS",
    "Solar Photovoltaic": "SUN",
    "Solar Thermal with Energy Storage": "SUN",
    "Solar Thermal without Energy Storage": "SUN",
    "Onshore Wind Turbine": "WND",
    "Offshore Wind Turbine": "WND",
    "Geothermal": "GEO",
    "Batteries": "BAT",
    "Flywheels": "OES",
    "Natural Gas with Compressed Air Storage": "OES",
}
# In service or on standby. Units out of service take no share.
RUNNING = {"OP", "SB"}


def group(rows):
    """Rows of plant, balancing authority, technology, status and MW."""
    plants = {}
    for ref, area, technology, status, mw in rows:
        if not area or not mw or status not in RUNNING:
            continue
        item = plants.setdefault(str(ref), [area, defaultdict(float)])
        if item[0] != area:
            raise ValueError(f"Plant {ref} is in two balancing authorities")
        item[1][TECHNOLOGIES.get(technology, "OTH")] += mw
    return {
        ref: [area, {k: round(v, 1) for k, v in sorted(fuels.items())}]
        for ref, (area, fuels) in plants.items()
    }


def build():
    CACHE.mkdir(parents=True, exist_ok=True)
    file = CACHE / "generators.parquet"
    if not file.exists():
        with urlopen(SOURCE, timeout=120) as response:
            file.write_bytes(response.read(50_000_000))
    if hashlib.sha256(file.read_bytes()).hexdigest() != SHA:
        file.unlink()
        raise ValueError("Review the changed generator inventory")
    with duckdb.connect() as db:
        db.read_parquet(str(file)).create_view("generators")
        (month,) = db.execute("SELECT max(report_date) FROM generators").fetchone()
        rows = db.execute(
            """SELECT plant_id_eia, balancing_authority_code_eia, technology_description,
              operational_status_code, capacity_mw FROM generators
              WHERE operational_status = 'existing' AND report_date <= $1
                AND (valid_until_date IS NULL OR valid_until_date > $1)
              ORDER BY plant_id_eia, generator_id""",
            [month],
        ).fetchall()
    plants = group(rows)
    if len(plants) < 12000:
        raise ValueError("Incomplete generator inventory")
    doc = {"asOf": month.strftime("%Y-%m"), "plants": plants}
    blob = gzip.compress(json.dumps(doc, separators=(",", ":")).encode(), mtime=0)
    OUT.write_bytes(blob)
    print(len(plants), "plants", doc["asOf"], len(blob), "bytes")


if __name__ == "__main__":
    build()
