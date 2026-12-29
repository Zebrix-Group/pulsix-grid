"""Audit the built public utility files without contacting any network service."""

import argparse
import gzip
import json
from collections import Counter
from pathlib import Path

from eia import AREA_FILES


def read(folder, name):
    with gzip.open(folder / f"{name}.json.gz") as f:
        return json.load(f)


def audit(folder):
    directory = read(folder, "utilities")["profiles"]
    rates = read(folder, "utility-rates")["byId"]
    wires = read(folder, "utility-wires")["byId"]
    states = {s.upper() for s in AREA_FILES if s != "us"}
    if {p["state"] for p in directory.values()} != states:
        raise ValueError("Directory coverage changed")
    all_keys = set()
    for state in sorted(states):
        expected = {
            key
            for key, p in directory.items()
            if p["state"] == state and (p.get("territoryFile") or p.get("territory"))
        }
        data = read(folder, "utility-areas-" + state.lower())
        if not expected or data["state"] != state or set(data["areas"]) != expected:
            raise ValueError(f"Incomplete {state} outlines")
        all_keys.update(expected)
    if set(read(folder, "utility-areas-us")["areas"]) != all_keys:
        raise ValueError("National preview differs from state detail")
    for key, p in sorted(directory.items()):
        uid = str(p["id"])
        w = wires.get(uid, {})
        yield {
            "key": key,
            "name": p["name"],
            "state": p["state"],
            "local": key in all_keys and not p.get("archiveName"),
            "archive": key in all_keys and bool(p.get("archiveName")),
            "missing": key not in all_keys,
            "schedules": bool(rates.get(uid)),
            "programs": bool(p.get("programs")),
            "charging": bool(p.get("charging")),
            "connections": bool(p.get("connections")),
            "lines": bool(w.get("archive")),
            "ferc": bool(w.get("stations") or w.get("lines")),
        }


def summary(rows):
    fields = list(rows[0])[3:]
    counts = {}
    for row in rows:
        for state in (row["state"], "US"):
            c = counts.setdefault(state, Counter())
            c["profiles"] += 1
            c.update({k: int(row[k]) for k in fields})
    fields = ["profiles", *fields]
    yield "| State | " + " | ".join(fields) + " |"
    yield "| --- |" + " ---: |" * len(fields)
    for st in sorted(counts, key=lambda s: (s == "US", s)):
        yield f"| {st} | " + " | ".join(str(counts[st][k]) for k in fields) + " |"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", help="Two-letter state or DC")
    parser.add_argument(
        "--gaps",
        choices=[
            "local",
            "schedules",
            "programs",
            "charging",
            "connections",
            "lines",
            "ferc",
            "outline",
        ],
    )
    args = parser.parse_args()
    rows = [
        row for row in audit(Path(".cache")) if not args.state or row["state"] == args.state.upper()
    ]
    if not rows:
        parser.error("No matching utility profiles")
    if args.gaps:
        for row in rows:
            if row["missing"] if args.gaps == "outline" else not row[args.gaps]:
                print(row["key"], row["name"])
    else:
        print(*summary(rows), sep="\n")
