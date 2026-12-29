import json

from interconnection_queues import layer, summarize

COUNTIES = {
    "48001": {"name": "Example County", "state": "TX", "coordinates": [-98.0, 31.0]},
    "04005": {"name": "Sample County", "state": "AZ", "coordinates": [-111.0, 35.0]},
}


def request(**changes):
    row = {
        "q_status": "active",
        "fips_code": 48001,
        "state": "TX",
        "type_1": "Solar",
        "type_2": None,
        "type_3": None,
        "mw_1": 100,
        "mw_2": None,
        "mw_3": None,
    }
    return row | changes


def test_active_requests_are_summed_by_county():
    points, skipped = summarize(
        [
            request(),
            request(type_2="Battery", mw_2=150.5),
            request(q_status="withdrawn", mw_1=900),
            request(q_status="operational", mw_1=900),
            request(q_status="suspended", mw_1=900),
        ],
        COUNTIES,
    )
    assert [p["value"] for p in points] == [350.5]
    assert (
        points[0]["label"]
        == "Example County, TX · 2 generation and storage requests · led by solar"
    )
    assert not any(skipped.values())


def test_leading_zero_in_county_code_is_restored():
    points, _ = summarize([request(fips_code=4005, state="AZ")], COUNTIES)
    assert points[0]["id"] == "county-04005"
    assert "1 generation and storage request ·" in points[0]["label"]


def test_missing_capacity_is_left_out_and_counted():
    points, skipped = summarize([request(mw_1=None), request(mw_1=0)], COUNTIES)
    assert points == []
    assert skipped["no capacity"] == 2


def test_missing_unknown_or_conflicting_counties_are_not_placed():
    rows = [request(fips_code=None), request(fips_code=99999), request(state="NM")]
    points, skipped = summarize(rows, COUNTIES)
    assert points == []
    assert skipped["no matching county"] == 3
    assert skipped["unplaced MW"] == 300


def test_layer_text_fits_the_sdk_limits():
    points, _ = summarize([request()], COUNTIES)
    result = json.loads(json.dumps(layer(points), allow_nan=False))
    assert result["title"] == "Proposed capacity in active queues"
    assert result["unit"] == "MW proposed"
    assert "Census" in result["source"]
    assert len(result["title"]) <= 64
    assert len(result["unit"]) <= 20
    assert len(result["source"]) <= 180
    assert len(result["license"]) <= 100
    assert len(points[0]["label"]) <= 100
