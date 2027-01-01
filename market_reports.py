"""Normalize operator reports into UTC interval ends, area prices and separate reserve products."""

import csv
import io
from datetime import UTC, datetime
from zipfile import ZipFile
from zoneinfo import ZoneInfo

from market_data import HOUR, number

STEP = 300_000
CA_HUBS = {f"TH_{k}_GEN-APND": k for k in ("NP15", "SP15", "ZP26")}
NY_ZONES = {
    "61752": "West",
    "61753": "Genesee",
    "61754": "Central",
    "61755": "North",
    "61756": "Mohawk Valley",
    "61757": "Capital",
    "61758": "Hudson Valley",
    "61759": "Millwood",
    "61760": "Dunwoodie",
    "61761": "NYC",
    "61762": "Long Island",
}
NE_ZONES = dict(
    enumerate(
        (
            "Internal hub",
            "Maine",
            "New Hampshire",
            "Vermont",
            "Connecticut",
            "Rhode Island",
            "SE Mass",
            "W/C Mass",
            "Boston",
        ),
        4000,
    )
)
NE_RESERVES = {
    7000: "Rest of system",
    7001: "SW Connecticut",
    7002: "Connecticut",
    7003: "NE Mass / Boston",
}
PJM_HUBS = (
    51217,
    116013751,
    35010337,
    34497151,
    34497127,
    34497125,
    33092315,
    33092313,
    33092311,
    4669664,
    51288,
    51287,
)


def ms(dt):
    if dt.tzinfo is None:
        raise ValueError("Missing offset")
    return int(dt.timestamp() * 1000)


def eastern(dt, zone=None):
    # Never map a repeated hour to the wrong offset. Some public reports
    # omit the zone or the repeated-hour marker, so leave a gap in that case.
    tz = ZoneInfo("America/New_York")
    valid = set()
    for fold in (0, 1):
        local = dt.replace(tzinfo=tz, fold=fold)
        if zone and local.tzname() != zone:
            continue
        if local.astimezone(UTC).astimezone(tz).replace(tzinfo=None) == dt:
            valid.add(ms(local))
    return valid.pop() if len(valid) == 1 else None


def amount(value):
    return None if value in ("", None) else number(value)


def reserve(area, product, mw=None, price=None, required=None):
    return {
        "area": area,
        "product": product,
        "mw": amount(mw),
        "price": amount(price),
        "required": amount(required),
    }


def nyiso(raw, kind):
    values = {}
    for r in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        zone = NY_ZONES.get(r["PTID"])
        if not zone:
            continue
        stamp = datetime.strptime(
            r["Time Stamp"], "%m/%d/%Y %H:%M" if kind == "da" else "%m/%d/%Y %H:%M:%S"
        )
        t = eastern(stamp, r.get("Time Zone"))
        if t is None:
            continue
        if kind == "reserves":
            for name, field in (
                ("10 min spin", "10 Min Spinning Reserve"),
                ("10 min non-sync", "10 Min Non-Synchronous Reserve"),
                ("30 min operating", "30 Min Operating Reserve"),
            ):
                price = r[field + " ($/MWHr)"]
                if price:
                    values.setdefault(t, []).append(reserve(zone, name, price=price))
        elif r["LBMP ($/MWHr)"]:
            if kind == "da":
                t += HOUR
            values.setdefault(t, {})[zone] = number(r["LBMP ($/MWHr)"])
    return values


def caiso(raw, kind):
    values = {}
    with ZipFile(io.BytesIO(raw)) as archive:
        files = archive.infolist()
        if (
            len(files) != 1
            or not files[0].filename.lower().endswith(".csv")
            or files[0].file_size > 6_000_000
        ):
            raise ValueError("Expected one bounded OASIS CSV")
        with archive.open(files[0]) as data:
            for r in csv.DictReader(io.TextIOWrapper(data, encoding="utf-8-sig")):
                if r["MARKET_RUN_ID"] != ("DAM" if kind == "da" else "RTM"):
                    continue
                t = ms(datetime.fromisoformat(r["INTERVALENDTIME_GMT"]))
                if kind == "reserves":
                    if r["ANC_REGION"] != "AS_CAISO" or r["RESULT_TYPE"] != "AS_MW":
                        continue
                    product = {"SR": "Spinning", "NR": "Non-spinning"}.get(r["ANC_TYPE"])
                    if product and r["MW"]:
                        values.setdefault(t, []).append(reserve("AS_CAISO", product, mw=r["MW"]))
                elif r["LMP_TYPE"] == "LMP" and r["NODE"] in CA_HUBS:
                    price = r["MW" if kind == "da" else "VALUE"]
                    if price:
                        values.setdefault(t, {})[CA_HUBS[r["NODE"]]] = number(price)
    return values


def new_england_archive(raw, kind, day):
    values = {}
    for r in csv.reader(io.StringIO(raw.decode("utf-8-sig"))):
        if not r or r[0] != "D":
            continue
        zone = NE_ZONES.get(int(r[3 if kind == "da" else 1]))
        if not zone:
            continue
        if kind == "da":
            if datetime.strptime(r[1], "%m/%d/%Y").date() != day or not r[2].isdigit():
                continue
            start = datetime.combine(day, datetime.min.time()).replace(hour=int(r[2]) - 1)
        else:
            if r[2].endswith("X"):
                continue  # Repeated hour marker without an explicit UTC offset.
            start = datetime.combine(day, datetime.strptime(r[2], "%H:%M:%S").time())
        t = eastern(start)
        if t is not None and r[6]:
            values.setdefault(t + (HOUR if kind == "da" else STEP), {})[zone] = number(r[6])
    return values


def new_england_api(doc, kind):
    key = "FiveMinLmp" if kind == "rt" else "FiveMinReservePrice"
    rows = doc[key + "s"][key]
    values = {}
    for r in [rows] if isinstance(rows, dict) else rows:
        t = ms(datetime.fromisoformat(r["BeginDate"])) // STEP * STEP + STEP
        if kind == "rt":
            zone = NE_ZONES.get(int(r["Location"]["@LocId"]))
            if zone and r.get("LmpTotal") is not None:
                values.setdefault(t, {})[zone] = number(r["LmpTotal"])
        else:
            zone = NE_RESERVES.get(int(r["ReserveZoneId"]))
            if not zone:
                continue
            for product, prefix in (
                ("10 min spin", "Tmsr"),
                ("10 min non-spin", "Tmnsr"),
                ("30 min operating", "Tmor"),
            ):
                mw, price = r.get(prefix + "DesignatedMw"), r.get(prefix + "ClearingPrice")
                if mw not in (None, "") or price not in (None, ""):
                    values.setdefault(t, []).append(reserve(zone, product, mw, price))
    return values


def pjm(doc, kind):
    values = {}
    for r in doc["items"]:
        dt = datetime.fromisoformat(r["datetime_beginning_utc"])
        t = ms(dt if dt.tzinfo else dt.replace(tzinfo=UTC)) + (HOUR if kind == "da" else STEP)
        if kind == "reserves":
            row = reserve(
                r["area"],
                r["reserve_type"],
                r.get("reserve_quantity"),
                r.get("market_clearing_price"),
                r.get("reserve_requirement"),
            )
            # Shortage pricing is an operator flag. Do not infer it from MW.
            indicator = str(r.get("shortage_indicator")).strip().lower()
            if indicator in ("0", "1", "false", "true"):
                row["shortagePricing"] = indicator in ("1", "true")
            if any(row[k] is not None for k in ("mw", "price", "required")):
                values.setdefault(t, []).append(row)
        elif int(r["pnode_id"]) in PJM_HUBS and r.get("total_lmp_" + kind) is not None:
            values.setdefault(t, {})[r["pnode_name"]] = number(r["total_lmp_" + kind])
    return values
