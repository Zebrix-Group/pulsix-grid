"""Run one local research cycle. No cloud account or upload required."""

import argparse
import json
from pathlib import Path

from research.archive import payload, run
from research.engine import REVISION


class LocalStore:
    def __init__(self, root):
        self.root = root

    def read(self, key):
        file = self.root / key
        return json.loads(file.read_bytes()) if file.exists() else None

    def once(self, key, value):
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        raw = payload(value)
        try:
            with path.open("xb") as out:
                out.write(raw)
            return value
        except FileExistsError:
            return self.read(key)

    def replace(self, key, value):
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(payload(value))
        tmp.replace(path)


def main():
    import chronos
    import torch
    from huggingface_hub import snapshot_download

    from research.regions import PAIRS, collect_all

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region", choices=["ercot", *PAIRS, "all"], default="ercot")
    parser.add_argument(
        "--competitors", action="store_true", help="Include TimesFM 2.5 and Chronos-Bolt Small"
    )
    parser.add_argument(
        "--intervals",
        action="store_true",
        help="Isolated local five-minute trial for MISO, SPP, CAISO or NYISO",
    )
    args = parser.parse_args()
    if args.intervals:
        from research.intervals import FIVE_MINUTE, collect

        if args.region not in FIVE_MINUTE:
            parser.error("Choose one of miso, spp, caiso or nyiso for --intervals")
    region = args.region
    path = snapshot_download(
        "amazon/chronos-2",
        revision=REVISION,
        allow_patterns=["config.json", "model.safetensors"],
        token=False,
    )
    torch.set_num_threads(2)
    pipe = chronos.Chronos2Pipeline.from_pretrained(path, device_map="cpu", local_files_only=True)
    if args.competitors:
        from research.models import local_models

        pipe = local_models(pipe, snapshot_download)
    store = LocalStore(Path(".cache/research"))

    def publish(name, batch=None):
        print(run(store, pipe, batch))
        LocalStore(Path(".cache")).replace(
            f"research-{name}.json", store.read(f"public/{name}.json")
        )

    if args.intervals:
        publish(region + "-5m", collect(region, store))
        return
    if region in ("ercot", "all"):
        publish("ercot")
    if region != "ercot":
        requested = list(PAIRS) if region == "all" else [region]
        done = set()
        for name, batch in collect_all(requested):
            publish(name, batch)
            done.add(name)
        if done != set(requested):
            raise RuntimeError("Some markets unavailable")


if __name__ == "__main__":
    main()
