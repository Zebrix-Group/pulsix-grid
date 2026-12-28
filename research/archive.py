"""First-issued forecasts and first-complete observations are immutable, indexed by UTC hour."""

import json
from datetime import UTC, datetime

from research.engine import HOUR, STEP, VERSION, actual, clock, collect, leaderboard, predict


def key(kind, t, version=VERSION):
    hour = datetime.fromtimestamp(t / 1000, UTC)
    return f"{version}/{kind}/{hour:%Y/%m/%d/%H}.json"


def payload(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode()


def summary(row):
    return {
        "competitorWeights": row.get("competitorWeights", {}),
        **{
            name: row.get(name)
            for name in (
                "hour",
                "cutoff",
                "issued",
                "isoUpdated",
                "fuelUpdated",
                "targets",
                "readAt",
            )
        },
    }


def update(archive, latest, rows, issue):
    # Join every overlapping target to the same observation. Never substitute a newer ISO forecast.
    version = issue.get("version", VERSION)
    hourly = version != VERSION and issue.get("sampleMinutes") != 5
    records = [r for r in latest if issue["hour"] - 168 * HOUR < r["hour"] < issue["hour"]]
    records.append(summary(issue))
    for r in records:
        for x in r["targets"]:
            end = x["end"]
            if "actual" in x or end > issue["cutoff"]:
                continue
            values = (
                rows.get(end)
                if hourly
                else actual(rows, end, issue["readAt"], list(x["models"]["chronos"]))
            )
            if not values:
                continue
            truth = archive.once(
                key("actuals", end, version),
                {
                    "end": end,
                    "actual": values,
                    "seen": issue["readAt"],
                    "published": issue["fuelUpdated"],
                    "samples": [values]
                    if hourly
                    else [rows[end - i * STEP] for i in reversed(range(12))],
                },
            )
            x.update(actual=truth["actual"], observed=truth["seen"])
            archive.once(
                key("comparisons", r["hour"], version).replace(
                    ".json", f"-{(end - r['hour']) // HOUR - 1}.json"
                ),
                {
                    "version": version,
                    "market": issue.get("market", "ERCOT"),
                    "competitorWeights": r.get("competitorWeights", {}),
                    "isoRetrieved": r.get("readAt"),
                    "issued": r["issued"],
                    "cutoff": r["cutoff"],
                    "isoUpdated": r["isoUpdated"],
                    **x,
                },
            )
    return records


def timeline(records, rows, fields, issue):
    # Only observed production and issued forecasts cross this boundary.
    # A historical line for context never adds a case to the prospective leaderboard.
    def values(group):
        return {k: group[k] for k in fields if group.get(k) is not None}

    outcomes = {}
    history = []
    for record in records:
        targets = []
        for x in record["targets"]:
            if "actual" in x:
                outcomes[x["end"]] = values(x["actual"])
            targets.append(
                {
                    "end": x["end"],
                    "iso": values(x["iso"]),
                    "models": {
                        name: values(x["models"][name])
                        for name in ("weather", "chronos", "bolt", "timesfm", "hold")
                        if name in x["models"]
                    },
                }
            )
        history.append({"issued": record["issued"], "cutoff": record["cutoff"], "targets": targets})
    five = issue.get("version", VERSION) == VERSION or issue.get("sampleMinutes") == 5
    for end in sorted(rows):
        if end % HOUR or end > issue["cutoff"] or end in outcomes:
            continue
        observed = actual(rows, end, issue["readAt"], fields) if five else rows[end]
        if observed:
            outcomes[end] = values(observed)
    return {"issues": history, "observations": outcomes, "minutes": 5 if five else 60}


def run(archive, model, batch=None):
    rows, record = batch if batch is not None else collect()
    version = record.get("version", VERSION)
    market = record.get("market", "ERCOT")
    region = version.removesuffix("-v1")
    k = key("issues", record["hour"], version)
    issue = archive.read(k)
    if not issue:
        record["targets"] = predict(model, record)
        record["issued"] = clock()
        if record["issued"] >= record["hour"] + HOUR:
            raise ValueError("Delivery already began")
        issue = archive.once(k, record)
    state = archive.read(version + "/state.json") or {"records": []}
    if state["records"] and state["records"][-1]["hour"] > issue["hour"]:
        raise ValueError("Obsolete run")
    records = update(archive, state["records"], rows, issue)
    wx = issue["weather"]
    # Publish only selected fields. The full model context stays in the private archive.
    public = {
        "version": version,
        "market": market,
        "units": "MW",
        "updated": clock(),
        "weights": issue["weights"],
        "latest": summary(issue),
        "sites": len(wx["sites"]) if wx else 0,
        "recent": [
            {**summary(r), "targets": [r["targets"][0]]}
            for r in [i for i in records[:-1] if "actual" in i["targets"][0]][-24:]
        ],
        "board": leaderboard(
            records,
            list(issue["targets"][0]["models"]["chronos"]),
            list(issue["iso"][0]) if version != VERSION else ("solar", "wind"),
        ),
        "source": issue.get("source", "ERCOT"),
        "renewableSource": issue.get("renewableSource"),
    }
    public["timeline"] = timeline(records, rows, list(public["board"]), issue)
    if region == "caiso-5m":
        public["credit"] = (
            "California ISO, Today's Outlook · https://www.caiso.com/todays-outlook/supply"
        )
    archive.replace(version + "/state.json", {"records": records})
    archive.replace(f"public/{region}.json", public)
    return {
        "version": version,
        "issued": issue["issued"],
        "sites": public["sites"],
        "history": len(records),
        "models": list(issue["targets"][0]["models"]),
        "iso": list(issue["iso"][0]),
        "targets": len(issue["targets"]),
    }
