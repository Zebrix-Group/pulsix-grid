"""First-issued forecasts and first-complete observations are immutable, indexed by UTC hour."""

import json
from datetime import UTC, datetime

from research.engine import HOUR, STEP, VERSION, actual, clock, collect, leaderboard, predict


def key(kind, t):
    hour = datetime.fromtimestamp(t / 1000, UTC)
    return f"{VERSION}/{kind}/{hour:%Y/%m/%d/%H}.json"


def payload(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode()


def summary(row):
    return {
        name: row[name]
        for name in ("hour", "cutoff", "issued", "isoUpdated", "fuelUpdated", "targets")
    }


def update(archive, latest, rows, issue):
    # Join every overlapping target to the same observation. Never substitute a newer ISO forecast.
    records = [r for r in latest if issue["hour"] - 168 * HOUR < r["hour"] < issue["hour"]]
    records.append(summary(issue))
    for r in records:
        for x in r["targets"]:
            end = x["end"]
            if "actual" in x or end > issue["cutoff"]:
                continue
            values = actual(rows, end, issue["readAt"])
            if not values:
                continue
            truth = archive.once(
                key("actuals", end),
                {
                    "end": end,
                    "actual": values,
                    "seen": issue["readAt"],
                    "published": issue["fuelUpdated"],
                    "samples": [rows[end - i * STEP] for i in reversed(range(12))],
                },
            )
            x.update(actual=truth["actual"], observed=truth["seen"])
            archive.once(
                key("comparisons", r["hour"]).replace(
                    ".json", f"-{(end - r['hour']) // HOUR - 1}.json"
                ),
                {
                    "version": VERSION,
                    "issued": r["issued"],
                    "cutoff": r["cutoff"],
                    "isoUpdated": r["isoUpdated"],
                    **x,
                },
            )
    return records


def run(archive, model):
    rows, record = collect()
    k = key("issues", record["hour"])
    issue = archive.read(k)
    if not issue:
        record["targets"] = predict(model, record)
        record["issued"] = clock()
        if record["issued"] >= record["hour"] + HOUR:
            raise ValueError("Delivery already began")
        issue = archive.once(k, record)
    state = archive.read(VERSION + "/state.json") or {"records": []}
    if state["records"] and state["records"][-1]["hour"] > issue["hour"]:
        raise ValueError("Obsolete run")
    records = update(archive, state["records"], rows, issue)
    wx = issue["weather"]
    # Publish only selected fields. The full model context stays in the private archive.
    public = {
        "version": VERSION,
        "market": "ERCOT",
        "units": "MW",
        "updated": clock(),
        "weights": issue["weights"],
        "latest": summary(issue),
        "sites": len(wx["sites"]) if wx else 0,
        "recent": [{**summary(r), "targets": [r["targets"][0]]} for r in records[-25:-1]],
        "board": leaderboard(records),
    }
    archive.replace(VERSION + "/state.json", {"records": records})
    archive.replace("public/ercot.json", public)
    return {
        "version": VERSION,
        "issued": issue["issued"],
        "sites": public["sites"],
        "history": len(records),
        "models": list(issue["targets"][0]["models"]),
        "iso": list(issue["iso"][0]),
        "targets": len(issue["targets"]),
    }
