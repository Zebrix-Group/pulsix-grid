"""Check PJM Data Miner locally, then optionally serve the same in-memory snapshot."""

import argparse
import getpass
import json
import os
import sys
import warnings
from datetime import UTC, datetime

import direct

LABELS = {"rt": "Real-time hubs", "da": "Day-ahead hubs", "reserves": "Dispatched reserves"}


def prompt_key():
    if not sys.stdin.isatty():
        return ""
    # Do not fall back to echoing an API key when terminal control is unavailable.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass("PJM API subscription key (hidden): ").strip()
        except (getpass.GetPassWarning, EOFError, OSError):
            return ""


def verify():
    key = os.environ.get("PJM_API_KEY", "").strip() or prompt_key()
    if not key or not key.isascii() or not key.isprintable() or any(c.isspace() for c in key):
        print("Provide a PJM subscription key using a private terminal or PJM_API_KEY.")
        return 2
    os.environ["PJM_API_KEY"] = key
    data = json.loads(direct.get("api/direct/pjm", hosted=False))
    complete = True
    for kind, label in LABELS.items():
        report = data[kind]
        if report["error"]:
            print(label, report.get("issue", "No usable interval"), sep=" - ")
            complete = False
            continue
        end = datetime.fromtimestamp(report["end"] / 1000, UTC)
        print(f"{label} - {len(report['values'])} rows ending {end:%Y-%m-%d %H:%M UTC}")
        if kind != "da" and data["checked"] - report["end"] > 15 * 60_000:
            print(f"{label} - delayed by more than 15 minutes")
            complete = False
    rt, da = data["rt"]["values"], data["da"]["values"]
    if rt and da:
        common = rt.keys() & da.keys()
        print(f"Matched price hubs - {len(common)} of {len(direct.reports.PJM_HUBS)}")
        if not common:
            complete = False
    return 0 if complete else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check-only", action="store_true", help="Check all three reports and exit"
    )
    parser.add_argument("--port", type=int, default=4178)
    args = parser.parse_args()
    status = verify()
    if args.check_only or status == 2:
        return status
    if status:
        print("Some reports are unavailable or delayed. See the PJM panel for details.")
    from server import serve

    print(f"Open http://127.0.0.1:{args.port}/?region=pjm")
    serve(args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
