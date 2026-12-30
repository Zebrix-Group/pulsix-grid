import base64
import gzip
import json
from xml.etree import ElementTree

import pytest

import eia
import hosted
from package_hosted import chunks


def request(path, method="GET"):
    return hosted.handler({"requestContext": {"http": {"method": method}}, "rawPath": path}, None)


@pytest.mark.parametrize(
    "path",
    [
        "/api/meters",
        "/api/relationships",
        "/.cache/graph.json",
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


def test_only_opt_in_map_allows_same_origin_frames(tmp_path, monkeypatch):
    monkeypatch.setattr(hosted, "ROOT", tmp_path)
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist/index.html").write_text("map")
    event = {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/grid/map/"}
    normal = hosted.handler(event, None)
    assert normal["statusCode"] == 200
    assert "frame-ancestors 'none'" in normal["headers"]["content-security-policy"]
    event["queryStringParameters"] = {"embed": "1"}
    result = hosted.handler(event, None)
    assert result["statusCode"] == 200
    assert "frame-ancestors 'self'" in result["headers"]["content-security-policy"]
    event["rawPath"] = "/grid/map/api/config"
    assert (
        "frame-ancestors 'none'"
        in hosted.handler(event, None)["headers"]["content-security-policy"]
    )


def test_terrain_can_change_without_a_new_name(tmp_path, monkeypatch):
    monkeypatch.setattr(hosted, "ROOT", tmp_path)
    folder = tmp_path / "dist/assets"
    folder.mkdir(parents=True)
    names = ("elevation-texas.png", "scene-texas.json", "scene-a-0-12ab.bin", "index-abc.js")
    for name in names:
        (folder / name).write_bytes(b"x")
    cache = {n: request("/assets/" + n)["headers"]["cache-control"] for n in names}
    assert "immutable" not in cache["elevation-texas.png"]
    assert "immutable" not in cache["scene-texas.json"]
    assert "immutable" in cache["scene-a-0-12ab.bin"]
    assert "immutable" in cache["index-abc.js"]


def test_every_market_has_a_terrain_frame_that_covers_it():
    import json
    import math
    from pathlib import Path

    import prepare

    scenes = json.loads(Path("scenes.json").read_text())
    regions = {k for k in scenes if k != "national"}
    assert regions == {
        *("texas", "miso", "spp", "pjm", "caiso", "nyiso", "isone"),
        *("alaska", "hawaii"),
    }
    for region in regions:
        frame, n = scenes[region], 2 ** scenes[region]["z"]
        tiles = prepare.terrain_tiles(region)
        assert len(set(tiles)) == frame["width"] * frame["height"]
        (west, south), (east, north) = json.loads(Path(region + ".json").read_text())["bounds"]

        def column(lng, n=n):
            return (lng + 180) / 360 * n

        def row(lat, n=n):
            return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n

        assert frame["x"] <= column(west) and column(east) <= frame["x"] + frame["width"]
        assert frame["y"] <= row(north) and row(south) <= frame["y"] + frame["height"]


@pytest.mark.parametrize("domain", ["www.pulsixgrid.ai", "pulsixgrid.com", "www.pulsixgrid.com"])
def test_grid_redirect_preserves_link(domain):
    event = {
        "requestContext": {"http": {"method": "GET"}, "domainName": domain},
        "headers": {"host": "other.example"},
        "rawPath": "/grid/map/",
        "rawQueryString": "region=national&view=3d&a=%2F&a=2",
    }
    result = hosted.handler(event, None)
    assert result["statusCode"] == 308
    assert (
        result["headers"]["location"]
        == "https://pulsixgrid.ai/grid/map/?" + event["rawQueryString"]
    )
    event["rawQueryString"] = "bad\r\nlocation: other"
    assert hosted.handler(event, None)["statusCode"] == 400


def test_grid_apex_and_legacy_links(tmp_path, monkeypatch):
    monkeypatch.setattr(hosted, "ROOT", tmp_path)
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist/index.html").write_text("map")
    context = {"http": {"method": "GET"}, "domainName": "pulsixgrid.ai"}
    for path in ["/", "/grid/map", "/grid/map/", "/grid/map/api/config"]:
        assert (
            hosted.handler({"requestContext": context, "rawPath": path}, None)["statusCode"] == 200
        )
    for path in ["/api/meters", "/grid/map/api/meters", "/grid/map/api/relationships"]:
        assert (
            hosted.handler({"requestContext": context, "rawPath": path}, None)["statusCode"] == 404
        )


def test_energy_can_frame_only_the_explicit_grid_embed(tmp_path, monkeypatch):
    monkeypatch.setattr(hosted, "ROOT", tmp_path)
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist/index.html").write_text("map")

    def parents(domain, path="/", embed="1"):
        event = {
            "requestContext": {"http": {"method": "GET"}, "domainName": domain},
            "rawPath": path,
            "queryStringParameters": {"region": "national", "embed": embed},
        }
        policy = hosted.handler(event, None)["headers"]["content-security-policy"]
        return policy.split("frame-ancestors ")[1].split(";")[0]

    assert parents("pulsixgrid.ai") == "'self' https://pulsixenergy.ai"
    assert parents("pulsixgrid.ai", embed="0") == "'none'"
    assert parents("pulsixgrid.ai", "/grid/map/api/config") == "'none'"
    assert parents("pulsixenergy.ai") == "'self'"
    assert parents("other.example") == "'self'"


def test_grid_domain_describes_itself_to_search_engines():
    def read(path, domain="pulsixgrid.ai"):
        context = {"http": {"method": "GET"}, "domainName": domain}
        result = hosted.handler({"requestContext": context, "rawPath": path}, None)
        return result, base64.b64decode(result["body"]).decode()

    result, robots = read("/robots.txt")
    assert result["headers"]["content-type"] == "text/plain; charset=utf-8"
    assert "Allow: /\n" in robots and "Disallow" not in robots
    assert "Sitemap: https://pulsixgrid.ai/sitemap.xml" in robots
    result, sitemap = read("/sitemap.xml")
    assert result["headers"]["content-type"] == "application/xml"
    # Every map view names the home page as its canonical address, so it is the only entry.
    urls = [x.text for x in ElementTree.fromstring(sitemap).iter() if x.tag.endswith("}loc")]
    assert urls == ["https://pulsixgrid.ai/"]
    result, llms = read("/llms.txt")
    assert result["statusCode"] == 200 and llms.startswith("# Pulsix Grid\n")
    for region in (*eia.HOURLY, "texas", "miso", "spp", "alaska", "hawaii", "national"):
        assert f"https://pulsixgrid.ai/?region={region})" in llms
    proof = "google7b3944e2b0897b6a.html"
    assert read("/" + proof)[1] == "google-site-verification: " + proof
    assert read("/e77e47c22c16d9fddbad1a73b823ca65.txt")[1] == "e77e47c22c16d9fddbad1a73b823ca65"
    # Pulsix Energy keeps its own copies.
    for path in ("/grid/map/robots.txt", "/grid/map/sitemap.xml", "/grid/map/llms.txt"):
        assert read(path, "pulsixenergy.ai")[0]["statusCode"] == 404
        assert read(path)[0]["statusCode"] == 404
