"""Southwest Power Pool public Marketplace reports. Match on GMT, never a local clock label."""

import csv
import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from market_data import ERRORS, HOUR, History, download, number

PROFILE = json.loads(Path(__file__).with_name("spp.json").read_bytes())
API = "https://portal.spp.org/file-browser-api/download/"
HUBS = {"SPPNORTH_HUB": "North", "SPPSOUTH_HUB": "South", "SWPW_HUB": "West"}
AREAS = ("SPP", "SWPW")
STEP = 300_000


def report(path):
    data = download(API + path, 9_000_000, timeout=6)
    return csv.DictReader(data.decode("utf-8-sig").splitlines())


def utc(value):
    dt = datetime.strptime(value, "%m/%d/%Y %H:%M:%S").replace(tzinfo=UTC)
    return int(dt.timestamp() * 1000)


def central(t):
    return datetime.fromtimestamp(t / 1000, ZoneInfo(PROFILE["timezone"]))


def prices(rows):
    result = {}
    for row in rows:
        hub = HUBS.get(row["Settlement Location"])
        if hub and row["LMP"]:
            result.setdefault(utc(row["GMTIntervalEnd"]), {})[hub] = number(row["LMP"])
    return result


def combined(rows, fields, stamp=lambda row: utc(row["GMTIntervalEnd"])):
    # Require both BAAs, even for zero output. Never add numbered reserve zones.
    groups = {}
    for row in rows:
        area = row["BAA"]
        if area not in AREAS or row.get("Reserve Zone", area) != area:
            continue
        if all(row[f] for f in fields):
            groups.setdefault(stamp(row), {})[area] = tuple(number(row[f]) for f in fields)
    return {
        t: tuple(a + b for a, b in zip(group["SPP"], group["SWPW"], strict=True))
        for t, group in groups.items()
        if len(group) == 2
    }


def generation(rows):
    def end(row):
        dt = datetime.strptime(row["GMT MKT Interval"], "%Y-%m-%dT%H:%M:%SZ")
        return int(dt.replace(tzinfo=UTC).timestamp() * 1000) + STEP

    def totals(name):
        return {
            t: sum(v) for t, v in combined(rows, [name + " Market", name + " Self"], end).items()
        }

    wind, solar = totals("Wind"), totals("Solar")
    return {
        "fuel": {t: [wind[t], solar[t]] for t in wind.keys() & solar.keys()},
        "storage": totals("Energy Storage"),
    }


def filename(t):
    dt = central(t)
    return dt.strftime("%Y%m%d%H%M") + ("d" if dt.fold else "") + ".csv"


def hourly_filename(t):
    # The hourly archives name the repeated 01:00 "0200", then the
    # following 02:00 "0200d". Five-minute archives instead use "0100d".
    dt = central(t)
    if dt.fold:
        return dt.strftime("%Y%m%d0200.csv")
    if central(t - HOUR).fold:
        return dt.strftime("%Y%m%d0200d.csv")
    return filename(t)


def forecast(key):
    now = int(time.time() * 1000)
    demand = key == "demand"
    path = "mtlf-vs-actual" if demand else "midterm-resource-forecast"
    prefix = "OP-MTLF-" if demand else "OP-MTRF-"
    fields = ["MTLF"] if demand else ["Wind Forecast MW", "Solar Forecast MW"]
    for i in (0, 1):
        t = now // HOUR * HOUR - i * HOUR
        try:
            rows = report(f"{path}?path=/{central(t):%Y/%m/%d}/{prefix}{hourly_filename(t)}")
            values = combined(rows, fields)
            if any(end > now for end in values):
                return now, {k: v[0] for k, v in values.items()} if demand else values
        except ERRORS:
            continue
    raise ValueError("Missing SPP forecast")


def interval(kind, t):
    # Settlement folders use the start day, filenames the end time.
    dt = central(t - STEP if kind in ("rt", "reserves") else t)
    if kind == "rt":
        path = f"rtbm-lmp-by-location?path=/{dt:%Y/%m}/By_Interval/{dt:%d}/RTBM-LMP-SL-"
        return prices(report(path + filename(t)))
    if kind == "reserves":
        rows = report(f"operating-reserves?path=/{dt:%Y/%m/%d}/RTBM-OR-{filename(t)}")
        return {k: sum(v) for k, v in combined(rows, ["Spin_Clr", "Supp_Clr"]).items()}
    directory = (dt.hour + 1) % 24
    rows = report(f"stlf-vs-actual?path=/{dt:%Y/%m/%d}/{directory:02d}/OP-STLF-{filename(t)}")
    return {k: v[0] for k, v in combined(rows, ["Actual"], lambda r: utc(r["GMTInterval"])).items()}


def read(job):
    kind, t = job
    try:
        if kind == "da":
            path = central(t).strftime(
                "da-lmp-by-settlement-location?path=/%Y/%m/By_Day/DA-LMP-SL-%Y%m%d0100.csv"
            )
            return {kind: prices(report(path))}
        if kind in AREAS:
            return {
                kind: list(report(f"generation-mix-historical?path=/{kind}/GenMix2Hour_{kind}.csv"))
            }
        if kind == "demand":
            for end in (t, t - STEP):
                try:
                    rows = interval(kind, end)
                    if rows:
                        return {kind: rows}
                except ERRORS:
                    continue
            return {}
        rows = interval(kind, t)
        return {kind: {t: rows[t]}} if t in rows else {}
    except ERRORS:
        return {}


class Market(History):
    hub_count = len(HUBS)

    def __init__(self):
        super().__init__()
        self.next = 0
        self.days = {}

    def snapshot(self):
        with self.lock:
            now = int(time.time() * 1000)
            if now < self.next:
                return self.last
            end = now // STEP * STEP
            # A small initial window, then fill recent gaps as new intervals publish.
            jobs = [(key, end) for key in (*AREAS, "demand")]
            for key in ("rt", "reserves"):
                for i in range(4 if key == "rt" else 2):
                    t = end - i * STEP
                    if i == 0 or t not in self.history[key]:
                        jobs.append((key, t))
            # Midnight is the last ending interval of the previous operating day.
            days = {central(t).date(): t for t in (end - 3 * STEP - 1, now)}
            self.days = {d: v for d, v in self.days.items() if d in days}
            jobs.extend(("da", t) for d, t in days.items() if d not in self.days)
            with ThreadPoolExecutor(6) as pool:
                results = list(pool.map(read, jobs))
            mix = []
            for (key, t), data in zip(jobs, results, strict=True):
                if key in AREAS:
                    mix.extend(data.pop(key, []))
                elif data.get("da") and all(len(v) == len(HUBS) for v in data["da"].values()):
                    self.days[central(t).date()] = data["da"]
            try:
                results.append(generation(mix))
            except ERRORS:
                pass
            results.extend({"da": v} for v in self.days.values())
            self.last = self.merge(results, now)
            self.next = now + 90000
            return self.last


market = Market()
