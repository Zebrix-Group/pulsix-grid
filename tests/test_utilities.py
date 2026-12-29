import hosted
import server
import utilities


def test_averages():
    assert utilities.average(131.4, 1000) == 13.14
    assert utilities.average(0, 50) == 0
    assert utilities.average(".", 100) is None
    assert utilities.average(1, 0) is None


def test_ownership(monkeypatch):
    def schedules(table, *_):
        if "Owner" in table:
            return [[11, "", 91, "Plant", "TX", "A", "OP", *([None] * 5), 22, 0.25]]
        return [
            [11, "", 91, "Plant", "TX", "", unit, "", "", "", kind, None, None, None, None, 100]
            for unit, kind in [("A", "J"), ("B", "S"), ("C", "J")]
        ]

    monkeypatch.setattr(utilities, "rows", schedules)
    data = {k: {"id": k, "assets": []} for k in (11, 22, 33)}
    utilities.attach_generators(data)
    assert [r[-2:] for r in data[11]["assets"]] == [[True, None], [True, 1], [True, None]]
    assert data[22]["assets"] == [[91, "Plant", "TX", "A", 100, False, 0.25]]
    assert data[33]["assets"] == []


def test_only_the_public_snapshot():
    assert hosted.allowed("data/utilities.json")
    assert server.public_path("/data/utilities.json").name == "utilities.json.gz"
    for name in ["data/utilities/raw.zip", "data/utilities/private.json", "data/utilities.json.gz"]:
        assert not hosted.allowed(name)
        assert server.public_path("/" + name) is None
