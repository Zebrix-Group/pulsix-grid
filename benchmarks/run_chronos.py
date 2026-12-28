"""CPU-only inference on independent past-only windows. No production imports."""

import json
import math
import time
from pathlib import Path

MODEL = "amazon/chronos-2"
REVISION = "915ec4364a8c2ad819c5cbfaf17fb092943969b0"
CONTEXT = 3 * 96
CACHE = Path(".cache")


def windows(values):
    # Hourly origins starting at local midnight after 72 complete hours.
    for stop in range(CONTEXT, len(values) - 1, 4):
        context = values[stop - CONTEXT : stop]
        actual = values[stop : stop + 2]
        if all(x is not None and math.isfinite(x) for x in context + actual):
            yield stop, context, actual


def main():
    import chronos
    import numpy as np
    import torch
    from huggingface_hub import snapshot_download

    data = json.loads((CACHE / "chronos-input.json").read_text())
    path = snapshot_download(
        MODEL, revision=REVISION, allow_patterns=["config.json", "model.safetensors"], token=False
    )
    model = chronos.Chronos2Pipeline.from_pretrained(path, device_map="cpu", local_files_only=True)
    torch.set_num_threads(6)
    output = {
        "model": MODEL,
        "revision": REVISION,
        "chronos": chronos.__version__,
        "torch": torch.__version__,
        "sha256": data["sha256"],
        "forecasts": {},
    }
    for key in next(iter(data["months"].values())):
        start = time.monotonic()
        batch = [
            (m, stop, x)
            for m, fields in data["months"].items()
            for stop, x, _ in windows(fields[key])
        ]
        if not batch:
            raise ValueError("No eligible windows")
        # Each item is its own forecasting task. Never share context across origins.
        inputs = np.array([x for _, _, x in batch], dtype=np.float32)[:, None, :]
        with torch.inference_mode():
            q, _ = model.predict_quantiles(
                inputs,
                prediction_length=2,
                quantile_levels=[0.1, 0.5, 0.9],
                cross_learning=False,
                batch_size=64,
            )
        output["forecasts"][key] = [
            [m, stop, tensor[0].tolist()] for (m, stop, _), tensor in zip(batch, q, strict=True)
        ]
        print(key, len(batch), round(time.monotonic() - start, 1), "seconds", flush=True)
    (CACHE / "chronos-output.json").write_text(json.dumps(output, allow_nan=False))


if __name__ == "__main__":
    main()
