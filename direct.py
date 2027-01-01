"""Read-only market snapshots. Separate the local credential boundary from public reports."""

import base64
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zipfile import BadZipFile
from zoneinfo import ZoneInfo

import market_reports as reports
from market_data import ERRORS, HOUR, download

ROUTES = {"api/direct/" + k: k for k in ("nyiso", "caiso", "pjm", "isone")}
KINDS = ("rt", "da", "reserves")
FAILURES = (*ERRORS, BadZipFile, RuntimeError)
NY = "https://mis.nyiso.com/public/csv/"
CA = "https://oasis.caiso.com/oasisapi/SingleZip?"
NE = "https://www.iso-ne.com/static-transform/csv/histRpts/"
ISO = "https://webservices.iso-ne.com/api/v1.1/"
PJM = "https://api.pjm.com/api/v1/"


def authorized(url, header, secret):
    # Credentials apply to the initial request only. Never forward them to a redirect.
    request = Request(url, headers={"Accept": "application/json", "User-Agent": "PulsixGrid/1.0"})
    request.add_unredirected_header(header, secret)
    with urlopen(request, timeout=7) as response:
        data = response.read(5_000_001)
    if len(data) > 5_000_000:
        raise ValueError("Oversized report")
    return json.loads(data)


def pjm_report(kind, day):
    # PJM rejects LMP queries sorted by UTC with an Eastern delivery-day filter.
    # Keep UTC timestamps in the results to distinguish the repeated fall hour.
    params = {"rowCount": 5000, "startRow": 1, "sort": "datetime_beginning_ept", "order": "Desc"}
    if kind == "reserves":
        endpoint = "dispatched_reserves"
        fields = "area,reserve_type,reserve_quantity,reserve_requirement,market_clearing_price,shortage_indicator"
    else:
        endpoint = "da_hrl_lmps" if kind == "da" else "rt_unverified_fivemin_lmps"
        fields = "pnode_id,pnode_name,total_lmp_" + kind
        if kind == "da":
            params["row_is_current"] = "TRUE"
        params["pnode_id"] = ";".join(map(str, reports.PJM_HUBS))
    params["fields"] = "datetime_beginning_utc," + fields
    params["datetime_beginning_ept"] = f"{day:%m/%d/%Y} 00:00to{day:%m/%d/%Y} 23:59"
    data = authorized(
        PJM + endpoint + "?" + urlencode(params),
        "Ocp-Apim-Subscription-Key",
        os.environ["PJM_API_KEY"],
    )
    return reports.pjm(data, kind)


def caiso_report(kind, now):
    # Bound downloads to a few recent hours, including the matching DAM hour.
    floor = datetime.fromtimestamp((now // HOUR) * 3600, UTC)
    query, version = {
        "da": ("PRC_LMP", 12),
        "rt": ("PRC_INTVL_LMP", 3),
        "reserves": ("AS_RESULTS", 1),
    }[kind]
    params = {
        "queryname": query,
        "version": version,
        "resultformat": 6,
        "market_run_id": "DAM" if kind == "da" else "RTM",
        "startdatetime": (floor - timedelta(hours=3)).strftime("%Y%m%dT%H:00-0000"),
        "enddatetime": (floor + timedelta(hours=1)).strftime("%Y%m%dT%H:00-0000"),
    }
    if kind == "reserves":
        params.update(anc_type="ALL", anc_region="AS_CAISO")
    else:
        params["node"] = ",".join(reports.CA_HUBS)
    return reports.caiso(download(CA + urlencode(params, safe=":,"), 2_000_000, timeout=5), kind)


def isone_report(kind, east, authenticated):
    if authenticated and kind != "da":
        path = (
            "fiveminutelmp/prelim/current/all"
            if kind == "rt"
            else "fiveminutereserveprice/prelim/current"
        )
        user = os.environ["ISONE_API_USERNAME"]
        password = os.environ["ISONE_API_PASSWORD"]
        auth = base64.b64encode(f"{user}:{password}".encode()).decode()
        return reports.new_england_api(
            authorized(ISO + path, "Authorization", "Basic " + auth), kind
        )
    # Public 4-hour files are released after the block closes. Use their actual
    # ending time, including the previous operating day through 04:00.
    end = east.hour // 4 * 4
    day = east.date()
    if not authenticated and end == 0:
        day -= timedelta(days=1)
        end = 24
    if kind == "da":
        path = f"da-lmp/WW_DALMP_ISO_{day:%Y%m%d}.csv"
    else:
        path = f"5min-rt-prelim/lmp_5min_{day:%Y%m%d}_{end - 4:02d}-{end:02d}.csv"
    return reports.new_england_archive(download(NE + path, 7_000_000, timeout=7), kind, day)


def fetch(market, kind, now, authenticated):
    east = datetime.fromtimestamp((now - reports.STEP) / 1000, ZoneInfo("America/New_York"))
    if market == "nyiso":
        suffix = {"rt": "realtime", "da": "damlbmp", "reserves": "rtasp"}[kind]
        name = suffix + ("" if kind == "reserves" else "_zone")
        raw = download(f"{NY}{suffix}/{east:%Y%m%d}{name}.csv", 2_000_000, timeout=6)
        return reports.nyiso(raw, kind)
    if market == "caiso":
        return caiso_report(kind, now)
    if market == "isone":
        return isone_report(kind, east, authenticated)
    if market == "pjm" and authenticated:
        return pjm_report(kind, east.date())
    raise ValueError("Unavailable")


def mode(market, hosted):
    # A public download is not by itself permission to republish an operator feed.
    allowed = os.environ.get("GRID_PUBLIC_REPORTS", "").split(",")
    if hosted and market not in allowed:
        return "restricted"
    if market == "pjm":
        if hosted:
            return "restricted"
        return "account" if os.environ.get("PJM_API_KEY") else "credentials"
    if market == "isone":
        if (
            not hosted
            and os.environ.get("ISONE_API_USERNAME")
            and os.environ.get("ISONE_API_PASSWORD")
        ):
            return "account"
        return "archive"
    return "public"


def snapshot(market, access, data, failed, now):
    def last(key):
        times = [t for t in data[key] if now - 24 * HOUR < t <= now and data[key][t]]
        if market == "nyiso" and key == "rt":
            # The NYISO file also contains forward 15-minute commitment prices.
            # Avoid treating that tail as observed RT dispatch after publication stalls.
            times = [
                t
                for t in times
                if t % (3 * reports.STEP) or t - reports.STEP in data[key] or t in data["reserves"]
            ]
        return max(times, default=0)

    rt = last("rt")
    res = last("reserves")
    da = ((rt or now) + HOUR - 1) // HOUR * HOUR

    def part(k, t):
        rows = data[k].get(t)
        return {"end": t if rows else None, "values": rows, "error": k in failed or not rows}

    return {
        "market": market,
        "access": access,
        "source": {
            "caiso": "California ISO OASIS",
            "isone": "ISO New England",
            "nyiso": "NYISO",
            "pjm": "PJM Data Miner",
        }[market],
        "checked": now,
        "rt": part("rt", rt),
        "da": part("da", da),
        "reserves": part("reserves", res),
    }


class Direct:
    def __init__(self, market, access):
        self.market = market
        self.access = access
        self.lock = threading.Lock()
        self.next = 0
        self.history = {k: {} for k in KINDS}
        self.next_ca = 0
        self.login_rejected = False

    def read(self, kind, now):
        try:
            if self.market == "caiso":
                # Space OASIS calls within a process and keep them inside the viewer timeout.
                delay = self.next_ca - time.monotonic()
                if delay > 0:
                    time.sleep(delay)
                self.next_ca = time.monotonic() + 5.2
            rows = fetch(self.market, kind, now, self.access == "account")
            return rows, None
        except HTTPError as exc:
            # Keep operator response bodies, URLs and request headers out of diagnostics.
            exc.close()
            return {}, exc.code
        except FAILURES:
            return {}, -1

    def read_isone(self, now):
        # The public day-ahead file needs no credentials. Stop on login rejection.
        if self.login_rejected:
            return {"rt": ({}, None), "da": self.read("da", now), "reserves": ({}, None)}
        with ThreadPoolExecutor(1) as pool:
            ahead = pool.submit(self.read, "da", now)
            price = self.read("rt", now)
            reserve = ({}, None) if price[1] in (401, 403, 429) else self.read("reserves", now)
            self.login_rejected = 401 in (price[1], reserve[1])
            return {"rt": price, "da": ahead.result(), "reserves": reserve}

    def get(self):
        with self.lock:
            if time.monotonic() < self.next:
                return self.cached
            now = int(time.time() * 1000)
            kinds = list(KINDS)
            if self.access in ("restricted", "credentials"):
                kinds = []
            elif self.access == "archive":
                kinds.remove("reserves")
            if self.market == "isone" and self.access == "account":
                paused = self.login_rejected
                reports_by_kind = self.read_isone(now)
                results = [reports_by_kind[k] for k in kinds]
            elif self.market == "caiso" or not kinds:
                results = [self.read(k, now) for k in kinds]
            else:
                with ThreadPoolExecutor(3) as pool:
                    results = list(pool.map(self.read, kinds, [now] * len(kinds)))
            failed = set()
            issues = {}
            for kind, (result, status) in zip(kinds, results, strict=True):
                if self.market == "isone" and self.access == "account" and status is not None:
                    if status in (401, 403):
                        self.history[kind].clear()
                    if kind == "da":
                        issues[kind] = "Could not load the public ISO-NE day-ahead file."
                    else:
                        issues[kind] = {
                            401: "ISO-NE rejected authentication (401). Check credentials and restart.",
                            403: "ISO-NE denied access (403). Check Web Services access.",
                            429: "ISO-NE rate limit reached (429). Wait before retrying.",
                            -1: "Could not retrieve or parse the ISO-NE report.",
                        }.get(status, f"ISO-NE request failed (HTTP {status}).")
                if self.market == "pjm" and status is not None:
                    if status in (401, 403):
                        self.history[kind].clear()
                    issues[kind] = {
                        401: "PJM rejected the subscription key (401).",
                        403: "PJM denied access to this report (403).",
                        429: "PJM rate limit reached (429). Wait before retrying.",
                        -1: "Could not retrieve or parse the PJM report.",
                    }.get(status, f"PJM request failed (HTTP {status}).")
                if not result or max(result, default=0) < max(self.history[kind], default=0):
                    failed.add(kind)
                # Do not cache future RTC or RTM forecasts as observations.
                allowed = now + (HOUR if kind == "da" else 0)
                self.history[kind] = {
                    t: v
                    for t, v in (self.history[kind] | result).items()
                    if now - 24 * HOUR < t <= allowed
                }
            self.cached = snapshot(self.market, self.access, self.history, failed, now)
            if self.market == "isone" and self.access == "account":
                if self.login_rejected:
                    self.cached["loginRejected"] = True
                if paused:
                    issues["rt"] = issues["reserves"] = (
                        "Sign-in paused after HTTP 401. Restart with your ISO Express credentials."
                    )
                elif reports_by_kind["rt"][1] in (401, 403, 429):
                    status = reports_by_kind["rt"][1]
                    issues["reserves"] = f"Skipped after the price request returned HTTP {status}."
                if self.login_rejected or reports_by_kind["rt"][1] == 403:
                    # A prior successful interval must not survive loss of account access.
                    for key in ("rt", "reserves"):
                        self.history[key].clear()
                        self.cached[key] = {"end": None, "values": None, "error": True}
                    if reports_by_kind["reserves"][1] == 401:
                        issues["rt"] = "Prices cleared after reserve authentication failed."
            if self.access == "account":
                name = "PJM" if self.market == "pjm" else "ISO-NE"
                for kind in kinds:
                    part = self.cached[kind]
                    if part["error"]:
                        part["issue"] = issues.get(
                            kind, f"No matching {name} interval in this update."
                        )
            self.next = time.monotonic() + (900 if self.access == "archive" else 240)
            return self.cached


instances = {}
guard = threading.Lock()


def get(path, *, hosted):
    market = ROUTES[path]
    access = mode(market, hosted)
    with guard:
        key = (market, access, hosted)
        if key not in instances:
            instances[key] = Direct(market, access)
        adapter = instances[key]
    return json.dumps(adapter.get(), allow_nan=False).encode()
