"""Check ISO Express reports privately and serve the same session on loopback."""

import argparse
import getpass
import json
import os
import sys
import warnings
from datetime import UTC, datetime

import direct


def configure():
    user = os.environ.get("ISONE_API_USERNAME", "").strip()
    password = os.environ.get("ISONE_API_PASSWORD", "")
    if not user and not password and sys.stdin.isatty():
        try:
            user = input("ISO Express email: ").strip()
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                password = getpass.getpass("ISO Express password (hidden): ")
        except (EOFError, OSError, getpass.GetPassWarning):
            return False
    if not user or ":" in user or not password or not (user + password).isprintable():
        return False
    os.environ["ISONE_API_USERNAME"] = user
    os.environ["ISONE_API_PASSWORD"] = password
    return True


def verify():
    if not configure():
        print("Use a private terminal or set both ISO-NE account variables.")
        return 2
    data = json.loads(direct.get("api/direct/isone", hosted=False))
    if data["access"] != "account":
        print("ISO Express authentication is unavailable.")
        return 2
    if data.get("loginRejected"):
        print("ISO Express sign-in paused (401). No automatic retries.")
        print("Use the registered email and ISO Express password. Day-ahead prices are public.")
    ok = True
    for kind, label in (("rt", "Real-time"), ("reserves", "Reserves"), ("da", "Day-ahead")):
        report = data[kind]
        if report["error"] or not report["values"]:
            print(label, report.get("issue", "No matching interval"), sep=" - ")
            ok = False
            continue
        end = datetime.fromtimestamp(report["end"] / 1000, UTC)
        print(f"{label} - {len(report['values'])} rows ending {end:%Y-%m-%d %H:%M UTC}")
        if kind != "da" and data["checked"] - report["end"] > 900_000:
            print(f"{label} - delayed by more than 15 minutes")
            ok = False

    rt, da = (data[k]["values"] or {} for k in ("rt", "da"))
    paired = rt.keys() & da.keys()
    print(f"Matched locations - {len(paired)} of {len(direct.reports.NE_ZONES)}")
    rows = data["reserves"]["values"] or []
    areas = {row["area"] for row in rows}
    print(f"Reserve areas - {len(areas)} of {len(direct.reports.NE_RESERVES)}")
    expected = len(direct.reports.NE_RESERVES) * 3
    coverage = {(row["area"], row["product"]) for row in rows if row["price"] is not None}
    print(f"Reserve clearing prices - {len(coverage)} of {expected}")
    if data.get("loginRejected"):
        return 1
    if len(coverage) != expected or len(paired) != len(direct.reports.NE_ZONES):
        print("Partial coverage. Missing fields remain unavailable.")
        ok = False
    return 0 if ok else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-only", action="store_true")
    parser.add_argument("--port", type=int, default=4197)
    args = parser.parse_args()
    status = verify()
    if args.check_only or status == 2:
        return status
    if status:
        print("Some reports are missing or delayed. See the ISO-NE reports panel.")
    from server import serve

    print(f"Open http://127.0.0.1:{args.port}/?region=isone")
    serve(args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
