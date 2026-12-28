"""Flatten locally downloaded comparison records into one row per target and source."""

import argparse
import csv
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

from research.engine import FIELDS, HOUR, VERSION


def iso(t):
    return datetime.fromtimestamp(t / 1000, UTC).isoformat() if t is not None else None


def records(doc):
    if doc["version"] != VERSION and not doc["version"].endswith("-v1"):
        raise ValueError("Unknown experiment version")
    for fuel in FIELDS if doc["version"] == VERSION else doc["models"]["chronos"]:
        row = {
            "market": doc.get("market", "ERCOT"),
            "iso_retrieved_utc": iso(doc.get("isoRetrieved")),
            "version": doc["version"],
            "source": fuel,
            "units": "MW",
            "issued_utc": iso(doc["issued"]),
            "cutoff_utc": iso(doc["cutoff"]),
            "iso_updated_utc": iso(doc["isoUpdated"]),
            "start_utc": iso(doc["end"] - HOUR),
            "end_utc": iso(doc["end"]),
            "actual_seen_utc": iso(doc["observed"]),
            "lead_minutes": round((doc["end"] - HOUR - doc["issued"]) / 60000, 2),
            "actual": doc["actual"].get(fuel),
        }
        for name in ("chronos", "weather", "bolt", "timesfm", "hold", "iso"):
            values = doc["iso"] if name == "iso" else doc["models"].get(name, {})
            pred = values.get(fuel)
            if name in ("timesfm", "bolt"):
                row[name + "_revision"] = doc.get("competitorWeights", {}).get(name)
            row[name] = pred
            row[name + "_error"] = (
                round(pred - row["actual"], 4)
                if pred is not None and row["actual"] is not None
                else None
            )
        yield row


def export(folder, stream):
    writer = None
    for file in sorted(folder.rglob("*.json")):
        for row in records(json.loads(file.read_bytes())):
            if writer is None:
                writer = csv.DictWriter(stream, fieldnames=list(row), lineterminator="\n")
                writer.writeheader()
            writer.writerow(row)
    if writer is None:
        raise ValueError("No completed comparison records")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("comparisons", type=Path)
    export(parser.parse_args().comparisons, sys.stdout)
