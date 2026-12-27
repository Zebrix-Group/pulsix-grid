import base64
import gzip
import json

import pytest

import hosted
from package_hosted import chunks


def request(path, method="GET"):
    return hosted.handler({"requestContext": {"http": {"method": method}}, "rawPath": path}, None)


@pytest.mark.parametrize(
    "path",
    [
        "/api/meters",
        "/private/viewer.py",
        "/../LICENSE",
        "/assets/../.env",
        "/data/other.json",
        "/server.py",
    ],
)
def test_only_public_routes(path):
    assert request(path)["statusCode"] == 404


def test_public_configuration():
    result = request("/api/config")
    assert json.loads(base64.b64decode(result["body"]))["meters"] == 0
    assert request("/api/ercot", "POST")["statusCode"] == 405
    assert request("/api/config", "HEAD")["body"] == ""


def test_layer_chunks_are_complete_and_downloadable(tmp_path, monkeypatch):
    monkeypatch.setattr(hosted, "ROOT", tmp_path)
    layers = {"lines": list(range(12001)), "stations": [1, 2], "plants": [3]}
    data = chunks({"layers": layers})
    folder = tmp_path / "dist/data"
    folder.mkdir(parents=True)
    for name, blob in data.items():
        (folder / (name + ".gz")).write_bytes(blob)

    def fetch(name):
        result = request("/data/" + name)
        assert result["headers"]["content-encoding"] == "gzip"
        return json.loads(gzip.decompress(base64.b64decode(result["body"])))

    manifest = fetch("texas.json")
    parts = [fetch(name) for name in manifest["chunks"]]
    assert len(parts) == 2
    assert [x for p in parts for x in p["lines"]] == list(range(12001))
    assert [x for p in parts for x in p["stations"]] == [1, 2]
    assert manifest["layers"] == {"plants": [3]}
