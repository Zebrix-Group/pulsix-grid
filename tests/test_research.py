"""No network, credentials, model downloads or historical data required."""

import base64
import copy
import io
import json
import sys
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

import hosted
from readings import FUELS
from research import archive, engine
from research.engine import FIELDS, HOUR, STEP

NOW = 500000 * HOUR


class Store:
    def __init__(self):
        self.objects = {}

    def read(self, k):
        return copy.deepcopy(self.objects.get(k))

    def once(self, k, value):
        return copy.deepcopy(self.objects.setdefault(k, copy.deepcopy(value)))

    def replace(self, k, value):
        self.objects[k] = copy.deepcopy(value)


def targets(hour, solar=15):
    return [
        {
            "end": hour + (h + 2) * HOUR,
            "iso": {"solar": solar, "wind": 0},
            "models": {
                m: dict.fromkeys(FIELDS, v)
                for m, v in [("chronos", 11), ("weather", 9), ("hold", 18)]
            },
        }
        for h in range(3)
    ]


def issue(hour):
    return {
        "hour": hour,
        "cutoff": hour,
        "fuelUpdated": hour,
        "isoUpdated": hour - 100,
        "issued": hour + 1000,
        "readAt": hour + 999,
        "targets": targets(hour),
        "iso": [{"solar": 15, "wind": 0}],
        "weather": None,
        "weights": "test",
    }


def test_actuals_require_12_complete_points():
    rows = {NOW - i * STEP: dict.fromkeys(FIELDS, i) for i in range(12)}
    assert engine.actual(rows, NOW, NOW - 1) is None
    assert engine.actual(rows, NOW, NOW)["solar"] == 5.5
    del rows[NOW - STEP]
    assert engine.actual(rows, NOW, NOW + HOUR) is None


def test_retries_lock_issue_and_comparisons(monkeypatch):
    store = Store()
    data = issue(NOW)
    data["inputs"] = {"private": True}
    rows = {}
    monkeypatch.setattr(archive, "collect", lambda: (rows, copy.deepcopy(data)))
    monkeypatch.setattr(archive, "clock", lambda: data["readAt"] + 1)
    monkeypatch.setattr(archive, "predict", lambda m, r: targets(r["hour"], m))
    archive.run(store, 15)
    archive.run(store, 999)
    assert store.read(archive.key("issues", NOW))["targets"][0]["iso"]["solar"] == 15
    data.update(issue(NOW + 2 * HOUR))
    rows.update({data["hour"] - i * STEP: dict.fromkeys(FIELDS, 10) for i in range(12)})
    archive.run(store, 888)
    public = store.read("public/ercot.json")
    assert "inputs" not in json.dumps(public)
    assert public["recent"][0]["targets"][0]["actual"]["solar"] == 10
    assert [x["mae"] for x in public["board"]["solar"]] == [1, 1, 5, 8]
    assert [x["model"] for x in public["board"]["gas"]] == ["chronos", "weather", "hold"]
    row = next(x for k, x in store.objects.items() if "/comparisons/" in k)
    assert row["iso"]["solar"] == 15 and row["actual"]["solar"] == 10
    assert "actual" not in store.read(archive.key("issues", NOW))["targets"][0]
    assert len(store.read(archive.key("actuals", data["hour"]))["samples"]) == 12


def test_only_matched_first_hour_is_ranked():
    r = issue(NOW)
    r["targets"][0]["actual"] = dict.fromkeys(FIELDS, 0)
    r["targets"][0]["iso"]["solar"] = None
    b = engine.leaderboard([r])
    assert b["solar"][0]["n"] == 0 and b["wind"][0]["mae"] == 0
    r["issued"] = NOW + HOUR
    assert engine.leaderboard([r])["wind"][0]["n"] == 0


def test_fuel_mix_storage_and_time():
    date = datetime.fromtimestamp(NOW / 1000, UTC).isoformat()
    readings = {v: {"gen": 10} for v in FUELS.values()}
    readings.update(
        {
            "Power Storage": {"gen": -7},
            "Power Storage Charging": {"gen": -8},
            "Power Storage Discharging": {"gen": 1},
        }
    )
    doc = {"lastUpdated": date, "data": {"test": {date: readings}}}
    row = engine.mix(doc, NOW)[NOW]
    assert row["total"] == 70 and row["charge"] == 8 and row["discharge"] == 1
    with pytest.raises(ValueError):
        engine.mix(doc, NOW + HOUR)


def test_weather_step_alignment_and_minimum_coverage():
    names = list(engine.SITES)[:3]
    obs = [
        {"icaoId": station, "temp": 9, "wspd": 10, "cover": "CLR", "obsTime": NOW // 1000}
        for station in engine.STATIONS[:3]
    ]
    sites = {
        name: dict(updated=NOW, **{k: [10, 20, 30, 40] for k in engine.FACTORS}) for name in names
    }
    w = engine.weather_inputs(obs, sites, [NOW], [NOW + HOUR, NOW + HOUR + STEP])
    assert w["future"]["skyCover"] == [10, 20] and w["past"]["windSpeed"] == [18.52]
    assert engine.weather_inputs(obs[:2], sites, [NOW], [NOW + STEP]) is None


def test_dark_solar():
    for hour, expected in [(6, 0), (18, 100)]:
        t = datetime(2026, 6, 1, hour, tzinfo=UTC).timestamp() * 1000
        assert engine.solar_envelope(t, 100) == expected


@pytest.mark.parametrize(
    "region,label",
    [
        ("ercot", "ERCOT"),
        ("miso", "MISO"),
        ("spp", "SPP"),
        ("pjm", "PJM"),
        ("caiso", "CAISO"),
        ("nyiso", "NYISO"),
        ("isone", "ISO-NE"),
    ],
)
def test_hosted_snapshot_fixed_read_only(monkeypatch, region, label):
    event = {
        "requestContext": {"http": {"method": "GET"}},
        "rawPath": "/grid/map/api/research/" + region,
    }
    monkeypatch.delenv("GRID_RESEARCH_BUCKET", raising=False)
    assert hosted.handler(event, None)["statusCode"] == 404
    monkeypatch.setenv("GRID_RESEARCH_BUCKET", "test")

    def get_object(**options):
        assert options == {"Bucket": "test", "Key": f"public/{region}.json"}
        return {
            "Body": io.BytesIO(json.dumps({"version": region + "-v1", "market": label}).encode())
        }

    monkeypatch.setitem(
        sys.modules,
        "boto3",
        SimpleNamespace(client=lambda _: SimpleNamespace(get_object=get_object)),
    )
    monkeypatch.setitem(
        sys.modules,
        "botocore.exceptions",
        SimpleNamespace(BotoCoreError=Exception, ClientError=Exception),
    )
    event["queryStringParameters"] = {"key": "private"}
    assert json.loads(base64.b64decode(hosted.handler(event, None)["body"]))["market"] == label
    label = "INVALID"
    assert hosted.handler(event, None)["statusCode"] == 503
    event["rawPath"] += "/issues"
    assert hosted.handler(event, None)["statusCode"] == 404


def test_csv_preserves_missing_iso_values_and_signed_errors(tmp_path):
    import csv

    from research.export import export
    from research.local import LocalStore

    store = LocalStore(tmp_path)
    doc = issue(NOW)
    doc.update(doc["targets"][0])
    doc.update(version=engine.VERSION, observed=NOW + 3 * HOUR, actual=dict.fromkeys(FIELDS, 10))
    path = "comparisons/day/record.json"
    store.once(path, doc)
    assert store.once(path, {"edited": True}) == doc
    stream = io.StringIO()
    export(tmp_path / "comparisons", stream)
    result = {row["source"]: row for row in csv.DictReader(io.StringIO(stream.getvalue()))}
    assert len(result) == 10
    assert result["solar"]["iso_error"] == "5"
    assert result["wind"]["iso_error"] == "-10"
    assert result["gas"]["iso_error"] == ""
    assert result["gas"]["weather_error"] == "-1"


def test_late_inference_cannot_issue(monkeypatch):
    doc = issue(NOW)
    monkeypatch.setattr(archive, "collect", lambda: ({}, doc))
    monkeypatch.setattr(archive, "predict", lambda *_: doc["targets"])
    monkeypatch.setattr(archive, "clock", lambda: NOW + HOUR)
    store = Store()
    with pytest.raises(ValueError, match="Delivery already began"):
        archive.run(store, None)
    assert not store.objects


def test_competitors_must_share_prospective_hours():
    earlier = issue(NOW)
    earlier["targets"][0]["actual"] = {"solar": 10}
    current = issue(NOW + HOUR)
    x = current["targets"][0]
    x.update(actual={"solar": 10})
    x["models"].update(timesfm={"solar": 10}, bolt={"solar": 7})
    board = engine.leaderboard([earlier, current])["solar"]
    assert {r["n"] for r in board} == {1}
    assert {r["model"]: r["mae"] for r in board} == {
        "chronos": 1,
        "weather": 1,
        "timesfm": 0,
        "bolt": 3,
        "iso": 5,
        "hold": 8,
    }
    current["issued"] = x["end"] - HOUR
    assert all(r["n"] == 0 for r in engine.leaderboard([current])["solar"])
    current["issued"] = NOW + HOUR
    del x["models"]["bolt"]["solar"]
    assert all(r["n"] == 0 for r in engine.leaderboard([current])["solar"])


def test_competitor_exports():
    from research.export import records

    x = issue(NOW)["targets"][0]
    x.update(
        actual={"solar": 11},
        observed=NOW + 3 * HOUR,
        issued=NOW,
        cutoff=NOW,
        version=engine.VERSION,
        isoUpdated=NOW,
        competitorWeights={"timesfm": "google", "bolt": "amazon"},
    )
    x["models"].update(timesfm={"solar": 14}, bolt={"solar": 10})
    row = next(r for r in records(x) if r["source"] == "solar")
    assert (row["timesfm_error"], row["bolt_error"]) == (3, -1)
    assert row["bolt_revision"] == "amazon"
