"""Build the interconnection queues layer from Berkeley Lab's Queued Up data."""

import argparse
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

import openpyxl
import shapefile
from shapely.geometry import shape

from prepare import CACHE, URLS, ensure

PAGE = "https://emp.lbl.gov/queues"
WORKBOOK = "queues-2025.xlsx"
WORKBOOK_URL = (
    "https://emp.lbl.gov/sites/default/files/2026-05/LBNL_Ix_Queue_Data_File_thru2025.xlsx"
)
AS_OF = "2025-12-31T00:00:00Z"
SHEET = "03. Complete Queue Data"
OUTPUT = "interconnection-queues.layer.json"


def capacity(row):
    """Reported MW by resource. Blank storage sizes on hybrids stay missing, never zero."""
    parts = Counter()
    for n in (1, 2, 3):
        mw = row[f"mw_{n}"]
        if isinstance(mw, (int, float)) and mw > 0:
            parts[row[f"type_{n}"] or "Other"] += mw
    return parts


def summarize(rows, counties):
    """Group active requests by county. Returns layer points and what could not be placed."""
    projects, power = Counter(), defaultdict(Counter)
    skipped = {"no capacity": 0, "no matching county": 0, "unplaced MW": 0}
    for row in rows:
        if row["q_status"] != "active":
            continue
        parts = capacity(row)
        if not parts:
            skipped["no capacity"] += 1
            continue
        fips = str(row["fips_code"] or "").zfill(5)
        county = counties.get(fips)
        # A code that disagrees with the listed state would put the project in the wrong place.
        if not county or county["state"] != row["state"]:
            skipped["no matching county"] += 1
            skipped["unplaced MW"] += sum(parts.values())
            continue
        projects[fips] += 1
        power[fips].update(parts)
    points = []
    for fips in sorted(projects):
        county, count = counties[fips], projects[fips]
        top = power[fips].most_common(1)[0][0].lower()
        noun = "request" if count == 1 else "requests"
        points.append(
            {
                "id": f"county-{fips}",
                "label": f"{county['name']}, {county['state']} · {count} generation and storage {noun} · led by {top}",
                "coordinates": county["coordinates"],
                "value": round(sum(power[fips].values()), 1),
            }
        )
    return points, skipped


def layer(points):
    return {
        "layerVersion": 1,
        "id": "interconnection-queues",
        "title": "Proposed capacity in active queues",
        "color": "#ff9f5a",
        "unit": "MW proposed",
        "source": "Berkeley Lab, Queued Up (2026 edition). County boundaries: U.S. Census Bureau",
        "license": "Check source terms before sharing: emp.lbl.gov/queues",
        "observation": "estimated",
        "asOf": AS_OF,
        "freshForMinutes": 525600,
        "points": points,
    }


def read_counties(path):
    counties = {}
    with shapefile.Reader(str(path), encodingErrors="replace") as reader:
        for item in reader.iterShapeRecords():
            props = item.record.as_dict()
            p = shape(item.shape.__geo_interface__).representative_point()
            counties[props["GEOID"]] = {
                "name": props["NAMELSAD"],
                "state": props["STUSPS"],
                "coordinates": [round(p.x, 4), round(p.y, 4)],
            }
    return counties


def read_requests(path):
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        rows = book[SHEET].iter_rows(min_row=2, values_only=True)
        keys = next(rows)
        for row in rows:
            if row[0] is not None:
                yield dict(zip(keys, row, strict=True))
    finally:
        book.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, help=f"Workbook you downloaded from {PAGE}")
    parser.add_argument("--refresh", action="store_true", help="Download the workbook again")
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    ensure("county.zip", URLS["county.zip"], False)
    if not args.file:
        try:
            ensure(WORKBOOK, WORKBOOK_URL, args.refresh)
        except OSError as error:
            raise SystemExit(f"{error}. Download the workbook from {PAGE} and pass --file.")
    points, skipped = summarize(
        read_requests(args.file or CACHE / WORKBOOK), read_counties(CACHE / "county.zip")
    )
    if not points:
        raise SystemExit("No active requests found. The workbook layout may have changed.")
    target = CACHE / OUTPUT
    target.write_text(
        json.dumps(layer(points), ensure_ascii=False, allow_nan=False), encoding="utf-8"
    )
    total = sum(p["value"] for p in points) / 1000
    print(
        f"{len(points)} counties, {total:,.1f} GW, data through {datetime.fromisoformat(AS_OF):%Y}"
    )
    print("Left out:", {k: round(v) for k, v in skipped.items()})
    print("Load it with Layers, Community layers, Add layer JSON:", target)


if __name__ == "__main__":
    main()
