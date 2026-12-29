import json

import pytest
import shapely as sh

import service_areas as areas
import utilities
import utility_incentives as ev
import utility_ownership as owners
from utility_supplements import energy_periods


def test_archive_guards(tmp_path, monkeypatch):
    monkeypatch.setattr(areas, "ARCHIVE_FILES", {"page": None})
    (tmp_path / "page").write_text(json.dumps({"features": []}))
    with pytest.raises(ValueError, match="Incomplete"):
        list(areas.historical(tmp_path))
    mask = sh.box(0, 0, 1, 1)
    assert areas.within_state(sh.box(1, 0, 2, 2), mask) is None
    assert areas.within_state(sh.box(-2, -2, 2, 2), mask).equals(mask)
    assert areas.within_state(sh.Point(0, 0), mask) is None
    p = sh.Polygon([(0, 0), (0.1, 0.1), (0.2, 0), (0.2, 0.3), (0, 0.3)])
    assert areas.reduced(p, 0.5, 0.01).area == pytest.approx(p.area, rel=0.01)


def test_system_owner_does_not_use_plant_operator_or_host_state(monkeypatch):
    plant = [10, "Operator", 42, "Solar", "", "", "NJ"] + [None] * 21 + ["Owner", 20, "NY", 115]
    monkeypatch.setattr(utilities, "rows", lambda *args: [plant])
    directory = {"10-NJ": {}, "20-NJ": {}, "20-NY": {"id": 20}}
    utilities.attach_connections(directory)
    assert directory["20-NY"]["connections"] == [[42, "Solar", "NJ", "Owner", 115]]
    assert not directory["10-NJ"] and not directory["20-NJ"]


def test_archive_owner_unique_across_ids():
    profiles = {
        1: {"id": 10, "name": "Utility"},
        2: {"id": 11, "name": "UTILITY"},
        3: {"id": 12, "name": "Other"},
    }
    assert owners.associations(profiles) == {"OTHER": 12}


def test_program_grouping():
    parser = ev.Incentives()
    parser.feed(
        '<h2>Residential Incentives</h2><h3>EV Managed Charging Program</h3><a href="/laws/utilities/23">A</a><a href="/laws/utilities/23">B</a><h3>Other</h3><a href="/laws/utilities/24">C</a>'
    )
    assert parser.rows == {23: {"Residential": ["Managed charging"]}}


def test_periods_do_not_turn_unpriced_blocks_into_free_energy():
    tier = {"unit": "kWh", "rate": 0.1}
    rows = [{"energyRateTiers": [tier | {"max": 500}, tier | {"rate": 0}]}]
    assert energy_periods(rows) == [[[500, 0.1], [None, 0]]]
    for extra in [{"unit": "kW"}, {"rate": None}, {"max": 400}]:
        assert energy_periods([{"energyRateTiers": [tier | {"max": 500}, tier | extra]}]) is None
