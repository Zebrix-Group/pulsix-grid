"""Score local Chronos outputs against matched baselines, without downloading data."""

import json
import math
from pathlib import Path
from statistics import fmean

CACHE = Path(".cache")
PRICE = {"north", "west"}
THRESHOLD = 100


def observation(raw, stop, quantiles):
    if len(quantiles) != 2 or any(len(q) != 3 or not all(map(math.isfinite, q)) for q in quantiles):
        raise ValueError("Expected finite P10, P50 and P90 for each step")
    if stop < 96 or stop + 2 > len(raw):
        raise ValueError("Invalid forecast origin")
    # Preserve raw P50 for point scoring. Widen crossed bounds around it
    # using only the model output, without excluding difficult examples.
    median = quantiles[-1][1]
    low, high = min(quantiles[-1]), max(quantiles[-1])
    change = (raw[stop - 1] - raw[stop - 3]) / 2
    trend = [raw[stop - 1] + change * factor for factor in (0.5, 0.75)]
    return {
        "hour": (stop // 4) % 24,
        "target": raw[stop + 1],
        "latest": raw[stop - 1],
        "yesterday": raw[stop + 1 - 96],
        "prior_ramp": raw[stop - 1] + raw[stop + 1 - 96] - raw[stop - 1 - 96],
        "chronos": median,
        "trend": trend[-1],
        "covered": low <= raw[stop + 1] <= high,
        "width": high - low,
        "reordered": sum(q != sorted(q) for q in quantiles),
        "endpoint_reordered": quantiles[-1] != sorted(quantiles[-1]),
        "crossed": max(raw[stop : stop + 2]) >= THRESHOLD,
        "p50_flag": max(q[1] for q in quantiles) >= THRESHOLD,
        "p90_flag": max(max(q) for q in quantiles) >= THRESHOLD,
        "trend_flag": max(trend) >= THRESHOLD,
    }


def metrics(rows, price):
    names = ["latest", "yesterday", "chronos"] + (["trend"] if price else ["prior_ramp"])
    return {
        "n": len(rows),
        "corrected_steps": sum(r["reordered"] for r in rows),
        "corrected_endpoints": sum(r["endpoint_reordered"] for r in rows),
        "mae": {k: round(fmean(abs(r[k] - r["target"]) for r in rows), 4) for k in names},
        "rmse": {
            k: round(math.sqrt(fmean((r[k] - r["target"]) ** 2 for r in rows)), 4) for k in names
        },
        "coverage_pct": round(100 * fmean(r["covered"] for r in rows), 2),
        "mean_width": round(fmean(r["width"] for r in rows), 3),
    }


def crossings(rows):
    eligible = [r for r in rows if r["latest"] < THRESHOLD]
    result = {"eligible": len(eligible), "events": sum(r["crossed"] for r in eligible)}
    for k in ("trend_flag", "p50_flag", "p90_flag"):
        hits = sum(r["crossed"] and r[k] for r in eligible)
        result[k] = {
            "hits": hits,
            "false_alarms": sum(r[k] for r in eligible) - hits,
            "misses": result["events"] - hits,
        }
    return result


def score(data, predictions):
    if data["sha256"] != predictions["sha256"]:
        raise ValueError("Inputs do not match forecast sources")
    out = {k: v for k, v in predictions.items() if k != "forecasts"}
    out["scores"] = {}
    for key, forecasts in predictions["forecasts"].items():
        rows = [
            dict(observation(data["months"][m][key], stop, q), month=m) for m, stop, q in forecasts
        ]
        price = key in PRICE
        result = {"all": metrics(rows, price)}
        for m in data["months"]:
            group = [r for r in rows if r["month"] == m]
            if group:
                result[m] = metrics(group, price)
        if price:
            result["crossings"] = crossings(rows)
        if key == "solar":
            # Retrospective slice only. Realized ramps are never a model input.
            drops = [r for r in rows if r["latest"] - r["target"] >= 1000]
            if drops:
                result["drops_over_1gw"] = metrics(drops, False)
        if key in {"solar", "irradiance"}:
            result["midday"] = metrics([r for r in rows if 10 <= r["hour"] < 16], False)
        out["scores"][key] = result
    return out


if __name__ == "__main__":
    report = score(
        json.loads((CACHE / "chronos-input.json").read_text()),
        json.loads((CACHE / "chronos-output.json").read_text()),
    )
    (CACHE / "chronos-scores.json").write_text(json.dumps(report, indent=2, allow_nan=False))
    for name, s in report["scores"].items():
        print(name, s["all"], s.get("crossings", s.get("midday", "")))
