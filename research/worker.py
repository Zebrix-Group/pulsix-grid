"""Scheduled research job. No API event can set model, source URL, bucket or object paths."""

import json
import os
import sys
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

from research.archive import payload, run

s3 = boto3.client("s3")
bucket = os.environ["ARCHIVE"]


class Store:
    def read(self, key):
        try:
            return json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())
        except ClientError as exc:
            if exc.response["Error"]["Code"] in ("NoSuchKey", "404"):
                return None
            raise

    def write(self, key, value, **kwargs):
        s3.put_object(
            Bucket=bucket, Key=key, ContentType="application/json", Body=payload(value), **kwargs
        )

    def once(self, key, value):
        try:
            self.write(key, value, IfNoneMatch="*")
            return value
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "PreconditionFailed":
                raise
            return self.read(key)

    def replace(self, key, value):
        self.write(key, value)


def load():
    # Pin the deployment binary, unpack once per warm runtime, no model hub or executable downloads.
    root = Path("/tmp") / os.environ["RUNTIME_SHA"]
    if not root.exists():
        from contextlib import closing

        from research.runtime import install

        response = s3.get_object(
            Bucket=os.environ["ARTIFACTS"],
            Key=os.environ["RUNTIME_KEY"],
            VersionId=os.environ["RUNTIME_VERSION"],
        )
        with closing(response["Body"]) as stream:
            install(stream, root.parent, root.name)
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(root))
    os.environ.update(
        HF_HUB_OFFLINE="1",
        HF_HUB_DISABLE_PROGRESS_BARS="1",
        HF_HOME="/tmp/hf",
        OMP_NUM_THREADS="2",
        OPENBLAS_NUM_THREADS="1",
        TORCH_HOME="/tmp/torch",
    )
    import chronos
    import torch

    torch.set_num_threads(2)
    base = chronos.Chronos2Pipeline.from_pretrained(
        str(root / "weights"), device_map="cpu", local_files_only=True
    )

    if os.environ.get("GRID_COMPETITORS") == "1":
        from research.models import MODELS, Ensemble

        return Ensemble(base, {k: root / k for k in MODELS})
    return base


model = None


def handler(event, context):
    global model
    if model is None:
        model = load()
    if event.get("validate"):
        from research.engine import collect, predict

        _, record = collect()
        targets = predict(model, record)
        return {
            "models": list(targets[0]["models"]),
            "targets": len(targets),
            "series": list(record["inputs"]),
        }
    result = run(Store(), model)
    print(json.dumps(result))
    return result


def regional_handler(event, context):
    """Run the six public EIA experiments and optional California trial. Validation performs inference without writes."""
    from research.engine import predict
    from research.regions import PAIRS, collect_all

    global model
    if model is None:
        model = load()
    results = {}
    trial = os.environ.get("GRID_CAISO_INTERVALS") == "1"
    for region, batch in collect_all(list(PAIRS), trial=trial):
        try:
            if event.get("validate"):
                record = batch[1]
                targets = predict(model, record)
                results[region] = {
                    "cutoff": record["cutoff"],
                    "sites": len(record["weather"]["sites"]) if record["weather"] else 0,
                    "series": list(targets[0]["models"]["chronos"]),
                    "operators": [
                        [k for k, v in t["iso"].items() if v is not None] for t in targets
                    ],
                    "models": list(targets[0]["models"]),
                }
            else:
                results[region] = run(Store(), model, batch)
        except Exception as exc:  # noqa: BLE001 - isolate regional failures and redact URLs
            print("Region failed", region, type(exc).__name__)
    print(json.dumps(results))
    if not PAIRS.keys() <= results.keys():
        raise ValueError("Regional research incomplete")
    return results
