import pytest

pytest.importorskip("duckdb")
from plant_fuels import group


def test_plants_split_by_fuel_and_leave_out_idle_units():
    rows = [
        (1, "PJM", "Natural Gas Steam Turbine", "OP", 100.0),
        (1, "PJM", "Petroleum Liquids", "SB", 20.0),
        (1, "PJM", "Conventional Steam Coal", "OS", 500.0),
        (2, "PJM", "Wood/Wood Waste Biomass", "OP", 5.0),
        (3, None, "Nuclear", "OP", 900.0),
        (4, "PJM", "Nuclear", "OS", 900.0),
    ]
    assert group(rows) == {"1": ["PJM", {"NG": 100, "OIL": 20}], "2": ["PJM", {"OTH": 5}]}
    with pytest.raises(ValueError):
        group([rows[0], (1, "MISO", "Nuclear", "OP", 1.0)])
