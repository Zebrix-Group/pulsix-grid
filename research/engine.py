"""Prospective grid research. All times are UTC epoch milliseconds and power is MW."""

import json
import math
import statistics
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from http.client import HTTPException
from urllib.request import Request, urlopen

from forecast import ERCOT, HOUR, NWS, SITES, grid, location, stamp

STEP = HOUR // 12
FUELS = {
    "solar": "Solar",
    "wind": "Wind",
    "gas": "Natural Gas",
    "coal": "Coal and Lignite",
    "nuclear": "Nuclear",
    "hydro": "Hydro",
    "other": "Other",
}
STORAGE = {"discharge": "Power Storage Discharging", "charge": "Power Storage Charging"}
FIELDS = ["total", *FUELS, *STORAGE]
STATIONS = ["KDFW", "KIAH", "KAUS", "KSAT", "KCRP", "KMAF", "KABI"]
SKY = {"CLR": 0, "SKC": 0, "CAVOK": 0, "FEW": 19, "SCT": 44, "BKN": 75, "OVC": 100, "VV": 100}
FACTORS = ("temperature", "windSpeed", "skyCover")
REVISION = "915ec4364a8c2ad819c5cbfaf17fb092943969b0"
STEPS = 3
VERSION = "ercot-v1"


def clock():
    return int(time.time() * 1000)


def read(url):
    req = Request(
        url,
        headers={
            "User-Agent": "PulsixGrid/1.0 (+https://pulsixai.io)",
            "Accept": "application/geo+json, application/json",
        },
    )
    with urlopen(req, timeout=12) as f:
        return json.loads(f.read(6000000))


def mix(doc, now):
    rows = {}
    updated = stamp(doc["lastUpdated"])
    if not -60000 <= now - updated <= 20 * 60000:
        raise ValueError("Expired fuel mix")
    for day in doc["data"].values():
        for date, r in day.items():
            t = stamp(date)
            if t > min(now, updated) or t % STEP:
                continue
            values = {k: (r.get(name) or {}).get("gen") for k, name in (FUELS | STORAGE).items()}
            if not all(
                type(x) in (int, float) and math.isfinite(x) and abs(x) < 150000
                for x in values.values()
            ):
                continue
            values["charge"] = abs(values["charge"])
            values["total"] = sum(values[k] for k in FUELS)
            rows[t] = values
    if not rows or now - max(rows) > 20 * 60000:
        raise ValueError("Missing recent generation")
    return rows


def weather_inputs(obs, sites, times, future):
    # Use a consistent set of stations for history and forecasts, never forward-fill a missing hour indefinitely.
    history = {name: [] for name in sites}
    for r in obs:
        if r["icaoId"] not in STATIONS:
            continue
        name = list(SITES)[STATIONS.index(r["icaoId"])]
        if name not in sites:
            continue
        if r.get("temp") is None or r.get("wspd") is None or r.get("cover") not in SKY:
            continue
        history[name].append((r["obsTime"] * 1000, r["temp"], r["wspd"] * 1.852, SKY[r["cover"]]))
    pairs = [
        name
        for name, rows in history.items()
        if rows and all(all(x is not None for x in sites[name][k]) for k in FACTORS)
    ]
    if len(pairs) < 3:
        return None
    prior = {k: [] for k in FACTORS}
    for t in times:
        points = [
            max((v for v in history[name] if t - 90 * 60000 <= v[0] <= t), default=None)
            for name in pairs
        ]
        valid = [v for v in points if v]
        for i, k in enumerate(FACTORS):
            prior[k].append(
                round(statistics.mean(v[i + 1] for v in valid), 2) if len(valid) >= 3 else None
            )
    if any(sum(v is not None for v in series) < 0.8 * len(times) for series in prior.values()):
        return None
    ahead = {
        k: [
            round(
                statistics.mean(sites[n][k][(t - 1) // HOUR - times[-1] // HOUR] for n in pairs), 2
            )
            for t in future
        ]
        for k in FACTORS
    }
    return {"past": prior, "future": ahead, "sites": {n: sites[n]["updated"] for n in pairs}}


def collect():
    now = clock()
    hour = now // HOUR * HOUR
    ends = [hour + (i + 2) * HOUR for i in range(STEPS)]

    def attempt(key):
        try:
            if key == "obs":
                return read(
                    "https://aviationweather.gov/api/data/metar?ids="
                    + ",".join(STATIONS)
                    + "&format=json&hours=30"
                )
            if key in SITES:
                return location(key, read(NWS + SITES[key][0]), [hour + HOUR, *ends], now)
            doc = read(ERCOT + key + ".json")
            return grid(doc, False, clock()) if key == "combine-wind-solar" else doc
        except (
            HTTPException,
            OSError,
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
            OverflowError,
        ):
            print("Source unavailable", key, flush=True)
            return None

    keys = ["fuel-mix", "combine-wind-solar", "obs", *SITES]
    with ThreadPoolExecutor(6) as pool:
        docs = dict(zip(keys, pool.map(attempt, keys), strict=True))
    fuel = docs["fuel-mix"]
    if not fuel:
        raise ValueError("ERCOT fuel mix unavailable")
    rows = mix(fuel, clock())
    cutoff = max(rows)
    if cutoff > hour + HOUR - STEP:
        raise ValueError("Hour rolled over during data collection")
    times = list(range(cutoff - 287 * STEP, cutoff + STEP, STEP))
    past = {k: [rows.get(t, {}).get(k) for t in times] for k in FIELDS}
    if any(x is None for x in past["total"][-12:]) or past["total"].count(None) > 12:
        raise ValueError("Generation gaps")
    future = list(range(cutoff + STEP, ends[-1] + STEP, STEP))
    sites = {n: docs[n] for n in SITES if docs[n]}
    wx = weather_inputs(docs["obs"] or [], sites, times, future)
    published, iso = docs["combine-wind-solar"] or (None, {})
    return rows, {
        "version": VERSION,
        "weights": REVISION,
        "hour": hour,
        "ends": ends,
        "cutoff": cutoff,
        "solarCapacity": fuel["monthlyCapacity"]["Solar"],
        "fuelUpdated": stamp(fuel["lastUpdated"]),
        "isoUpdated": published,
        "iso": [
            dict(zip(("wind", "solar"), iso.get(end, (None, None)), strict=True)) for end in ends
        ],
        "weather": wx,
        "inputs": past,
        "readAt": clock(),
    }


def solar_envelope(t, capacity, locations=SITES):
    # Approximate statewide daylight ceiling, not an estimate of measured irradiance.
    dt = datetime.fromtimestamp(t / 1000, UTC)
    day = (dt - datetime(dt.year, 1, 1, tzinfo=UTC)).total_seconds() / 86400
    r = math.pi / 180
    b = (360 / 365) * (day - 80) * r
    eq = 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)
    dec = 23.44 * r * math.sin(b)
    values = []
    for _, lon, lat in locations.values():
        h = ((day % 1) * 360 - 180 + lon + eq / 4) * r
        elevation = math.sin(lat * r) * math.sin(dec) + math.cos(lat * r) * math.cos(
            dec
        ) * math.cos(h)
        values.append(max(0, min(1, 3.5 * elevation)))
    return capacity * statistics.mean(values)


def predict(pipeline, record):
    import numpy as np
    import torch

    regional = "locations" in record
    step = HOUR if regional and record.get("sampleMinutes") != 5 else STEP
    samples = HOUR // step
    fields = list(record["inputs"])
    length = (record["ends"][-1] - record["cutoff"]) // step

    def array(series):
        return np.array(series, dtype=np.float32)

    def means(values):
        return [
            round(float(np.mean(values[i : i + samples])), 3)
            for i in range(length - STEPS * samples, length, samples)
        ]

    def run(wx):
        inputs = []
        for k in fields:
            item = {"target": array(record["inputs"][k])}
            if wx:
                for typ, key in [("past_covariates", "past"), ("future_covariates", "future")]:
                    item[typ] = {name: array(s) for name, s in wx[key].items()}
            inputs.append(item)
        with torch.inference_mode():
            q, _ = getattr(pipeline, "base", pipeline).predict_quantiles(
                inputs,
                prediction_length=length,
                quantile_levels=[0.5],
                cross_learning=False,
                batch_size=64,
            )
        return finish([pred[0, :, 0].float().cpu().numpy() for pred in q])

    def finish(points):
        result = {}
        for k, point in zip(fields, points, strict=True):
            if len(point) != length or not np.isfinite(point).all():
                raise ValueError("Invalid forecast")
            if k == "solar" and regional:
                # Hourly data lack a reliable capacity field. Constrain only full darkness.
                for j in range(length):
                    end = record["cutoff"] + (j + 1) * step
                    if not any(
                        solar_envelope(end - d, 1, record["locations"])
                        for d in (0, step // 2, step)
                    ):
                        point[j] = 0
            elif k == "solar":
                point = np.minimum(
                    point,
                    [
                        solar_envelope(record["cutoff"] + j * STEP, record["solarCapacity"])
                        for j in range(1, length + 1)
                    ],
                )
            result[k] = means(np.maximum(point, 0))
        return result

    models = {"chronos": run(None)}
    if record["weather"]:
        models["weather"] = run(record["weather"])
    if hasattr(pipeline, "competitors"):
        from research.models import MODELS

        extra = pipeline.competitors(list(record["inputs"].values()), length)
        if extra.keys() != MODELS.keys():
            raise ValueError("Incomplete model set")
        models.update({k: finish(v) for k, v in extra.items()})
        record["competitorWeights"] = {k: rev for k, (_, rev) in MODELS.items()}
    models["hold"] = {k: [v[-1]] * STEPS for k, v in record["inputs"].items()}
    return [
        {
            "end": end,
            "iso": record["iso"][i],
            "models": {name: {k: v[i] for k, v in preds.items()} for name, preds in models.items()},
        }
        for i, end in enumerate(record["ends"])
    ]


def actual(rows, end, as_of, fields=FIELDS):
    if end > as_of:
        return None
    points = [rows.get(end - j * STEP) for j in range(12)]
    if not all(points):
        return None
    if any(not set(fields) <= r.keys() for r in points):
        return None
    return {k: round(statistics.mean(r[k] for r in points), 3) for k in fields}


def leaderboard(records, fields=FIELDS, operators=("solar", "wind")):
    # One score per issue, first complete delivery hour only. Compare matched samples only.
    active = records[-1]["targets"][0]["models"] if records else {}
    extra = [name for name in ("bolt", "timesfm") if name in active]
    board = {}
    for k in fields:
        names = ["chronos", "weather", *extra, "hold"] + (["iso"] if k in operators else [])
        errors = {name: [] for name in names}
        for r in records:
            x = r["targets"][0]
            if x.get("actual", {}).get(k) is None or r["issued"] >= x["end"] - HOUR:
                continue
            preds = x["models"] | {"iso": x["iso"]}
            if any(preds.get(n, {}).get(k) is None for n in names):
                continue
            for n in names:
                errors[n].append(abs(preds[n][k] - x["actual"][k]))
        board[k] = sorted(
            [
                {"model": n, "n": len(v), "mae": round(statistics.mean(v), 3) if v else None}
                for n, v in errors.items()
            ],
            key=lambda x: x["mae"] or 0,
        )
    return board
