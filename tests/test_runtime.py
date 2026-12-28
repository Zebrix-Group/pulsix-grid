import hashlib
import io
from zipfile import ZipFile

import pytest

import readings
from research import archive, runtime
from research.engine import HOUR, STEP

T = 500000 * HOUR


def test_immutable_runtime(tmp_path, monkeypatch):
    buf = io.BytesIO()
    with ZipFile(buf, "w") as z:
        z.writestr("weights/model.safetensors", b"data" * 15000)
    sha = hashlib.sha256(buf.getvalue()).hexdigest()
    monkeypatch.setattr(runtime, "CHUNK", 1024)
    monkeypatch.setattr(runtime, "FLUSH", 8192)
    buf.seek(0)
    with pytest.raises(ValueError):
        runtime.install(buf, tmp_path, "0" * 64)
    assert not list(tmp_path.iterdir())
    buf.seek(0)
    root = runtime.install(buf, tmp_path, sha)
    assert (root / "weights" / "model.safetensors").read_bytes() == b"data" * 15000
    assert list(tmp_path.iterdir()) == [root]


def test_no_traversal_in_runtime(tmp_path):
    buf = io.BytesIO()
    with ZipFile(buf, "w") as z:
        z.writestr("../bad", b"wrong")
    buf.seek(0)
    with pytest.raises(ValueError):
        runtime.install(buf, tmp_path, hashlib.sha256(buf.getvalue()).hexdigest())
    assert not list(tmp_path.iterdir())


def test_interval_credit_and_staleness(monkeypatch):
    import json

    monkeypatch.setattr(
        readings, "california_days", lambda _: {T: {"solar": 5}, T + STEP: {"solar": 20}}
    )
    data = json.loads(readings.report("caiso", T))
    assert "California ISO" in data["credit"] and list(data["samples"]) == [str(T)]
    with pytest.raises(ValueError):
        readings.report("caiso", T + HOUR)
    with pytest.raises(ValueError):
        readings.report("pjm", T)


def test_history_whitelist_and_matched_observations():
    rows = {T - STEP * i: {"solar": 10, "private": 3} for i in range(12)}
    issue = {"version": "ercot-v1", "cutoff": T, "readAt": T + 1}
    x = {
        "end": T,
        "iso": {"solar": 11, "private": 3},
        "models": {"weather": {"solar": 11}, "private": {"solar": 12}},
    }
    r = {"issued": T - 2 * HOUR, "cutoff": T - 3 * HOUR, "inputs": "private", "targets": [x]}
    timeline = archive.timeline([r], rows, ["solar"], issue)
    assert timeline["observations"][T]["solar"] == 10
    assert b"private" not in archive.payload(timeline)
    del rows[T - STEP]
    assert not archive.timeline([r], rows, ["solar"], issue)["observations"]
    x["actual"] = {"solar": 9}
    assert archive.timeline([r], rows, ["solar"], issue)["observations"][T]["solar"] == 9
