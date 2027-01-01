"""Reproduce the ercot-v1 first-delivery-hour solar table from archived prospective records and score a
clear-sky-index persistence member on the same targets.

    uv run python benchmarks/solar_first_hour.py /path/to/ercot-v1 [2026-12-29 2026-12-30 2026-12-31]

The path is a read-only copy of s3://.../pulsixgridforecastresearch/ercot-v1 (comparisons/ and issues/).
"""

import glob
import json
import os
import sys
from datetime import UTC, datetime, timedelta

from research.solar_clearsky import clearsky_persistence

STEP = 300000


def load(base):
    rows = []
    for f in sorted(glob.glob(os.path.join(base, "comparisons/*/*/*/*.json"))):
        rel = os.path.relpath(f, os.path.join(base, "comparisons"))
        if not rel.endswith("-1.json"):
            continue
        with open(f) as fh:
            d = json.load(fh)
        issue_path = os.path.join(base, "issues", rel.rsplit("-", 1)[0] + ".json")
        inputs = None
        if os.path.exists(issue_path):
            with open(issue_path) as fh:
                inputs = json.load(fh)
        end = datetime.fromtimestamp(d["end"] / 1000, UTC) - timedelta(
            hours=6
        )  # CST (no DST in Dec/Jan)
        he = end.hour or 24
        date = (
            (end - timedelta(hours=1)).strftime("%Y-%m-%d")
            if end.hour == 0
            else end.strftime("%Y-%m-%d")
        )
        clear = None
        if inputs and inputs["inputs"]["solar"][-1] is not None:
            targets = [d["end"] - j * STEP for j in range(12)]
            clear = (
                sum(clearsky_persistence(inputs["inputs"]["solar"][-1], inputs["cutoff"], targets))
                / 12
            )
        rows.append(
            {
                "date": date,
                "he": he,
                "iso": (d.get("iso") or {}).get("solar"),
                "weather": (d.get("models") or {}).get("weather", {}).get("solar"),
                "actual": (d.get("actual") or {}).get("solar"),
                "clear": clear,
            }
        )
    return rows


def table(rows, days, lo, hi):
    s = [
        r
        for r in rows
        if r["date"] in days
        and lo <= r["he"] <= hi
        and None not in (r["iso"], r["weather"], r["actual"])
    ]
    n = len(s)

    def mae(f):
        vals = [abs(f(r) - r["actual"]) for r in s if f(r) is not None]
        return round(sum(vals) / len(vals), 2) if vals else None

    return {
        "n": n,
        "ercot": mae(lambda r: r["iso"]),
        "chronos2_weather": mae(lambda r: r["weather"]),
        "static_75_25": mae(lambda r: 0.75 * r["iso"] + 0.25 * r["weather"]),
        "clearsky_persistence": mae(lambda r: r["clear"]),
    }


if __name__ == "__main__":
    base = sys.argv[1]
    days = sys.argv[2:] or ["2026-12-29", "2026-12-30", "2026-12-31"]
    rows = load(base)
    print(
        json.dumps(
            {
                "HE10-16 (9 AM-4 PM CT)": table(rows, days, 10, 16),
                "HE17-18 (4-6 PM CT)": table(rows, days, 17, 18),
            },
            indent=1,
        )
    )
