"""Local, account-only feed inspection. Never imported by the hosted workers or viewer."""

import argparse
import base64
import itertools
import os
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

import direct
from forecast import stamp
from market_data import HOUR, number


def decode(market, doc, now):
    if market == "pjm":
        items = doc["items"]
        if int(doc["totalRows"]) != len(items):
            raise ValueError("Truncated PJM day")
    elif market == "isone":
        items = doc["GenFuelMixes"]["GenFuelMix"]
    else:
        raise ValueError("Unknown operator")
    rows = defaultdict(dict)
    for item in items:
        if market == "pjm":
            dt = datetime.fromisoformat(item["datetime_beginning_utc"])
            if dt.tzinfo and dt.utcoffset() != timedelta(0):
                raise ValueError("Expected UTC")
            t = int(dt.replace(tzinfo=UTC).timestamp() * 1000)
            if t % HOUR or t + HOUR > now:
                continue
            fuel, mw = item["fuel_type"], item["mw"]
        else:
            t = stamp(item["BeginDate"])
            if t > now:
                continue
            fuel, mw = item["FuelCategory"], item["GenMw"]
        if not fuel or fuel in rows[t]:
            raise ValueError("Duplicate or unknown fuel")
        rows[t][fuel] = number(mw)
    return dict(rows)


def fetch(market, now):
    day = datetime.fromtimestamp(now / 1000, ZoneInfo("America/New_York")).date()
    if market == "pjm":
        params = {
            "fields": "datetime_beginning_utc,fuel_type,mw",
            "rowCount": 5000,
            "startRow": 1,
            "datetime_beginning_ept": f"{day - timedelta(days=1):%m/%d/%Y} 00:00to{day:%m/%d/%Y} 23:59",
        }
        doc = direct.authorized(
            direct.PJM + "gen_by_fuel?" + urlencode(params),
            "Ocp-Apim-Subscription-Key",
            os.environ["PJM_API_KEY"],
        )
    elif market == "isone":
        creds = (os.environ["ISONE_API_USERNAME"] + ":" + os.environ["ISONE_API_PASSWORD"]).encode()
        doc = direct.authorized(
            direct.ISO + f"genfuelmix/day/{day:%Y%m%d}",
            "Authorization",
            "Basic " + base64.b64encode(creds).decode(),
        )
    else:
        raise ValueError("Unknown operator")
    return decode(market, doc, now)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("market", choices=["isone", "pjm"])
    market = parser.parse_args().market
    now = int(datetime.now(UTC).timestamp() * 1000)
    try:
        rows = fetch(market, now)
    except direct.FAILURES:
        raise SystemExit("Local account or report unavailable") from None
    if not rows:
        raise SystemExit("No usable intervals")
    times = sorted(rows)
    steps = sorted({(b - a) // 60000 for a, b in itertools.pairwise(times)})
    print(
        market,
        "local inspection only",
        len(times),
        "start times",
        steps,
        "minute gaps",
        "latest start",
        datetime.fromtimestamp(times[-1] / 1000, UTC).isoformat(),
    )


if __name__ == "__main__":
    main()
