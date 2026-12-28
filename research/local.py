"""Run one local research cycle. No cloud account or upload required."""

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

    path = snapshot_download(
        "amazon/chronos-2",
        revision=REVISION,
        allow_patterns=["config.json", "model.safetensors"],
        token=False,
    )
    torch.set_num_threads(2)
    pipe = chronos.Chronos2Pipeline.from_pretrained(path, device_map="cpu", local_files_only=True)
    store = LocalStore(Path(".cache/research"))
    print(run(store, pipe))
    LocalStore(Path(".cache")).replace("research-ercot.json", store.read("public/ercot.json"))


if __name__ == "__main__":
    main()
