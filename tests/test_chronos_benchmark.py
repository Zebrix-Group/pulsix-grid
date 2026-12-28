"""Synthetic fixtures only. CI needs neither model weights nor network access."""

from datetime import datetime

import pytest

from benchmarks.run_chronos import CONTEXT, windows
from benchmarks.score import crossings, observation, score
from benchmarks.texas import average, ends, generation, prices, weather


def test_market_interval_ends_and_mwh():
    times = ends("Jan")
    assert times[0].isoformat() == "2026-01-01T00:15:00-06:00"
    assert times[95].isoformat() == "2026-01-02T00:00:00-06:00"
    assert ends("Jul")[0].utcoffset() != times[0].utcoffset()
    with pytest.raises(ValueError):
        ends("Mar")
    labels = [f"{(j // 4) % 24}:{j % 4 * 15:02d}" for j in range(1, 97)]
    row = [datetime(2026, 1, 1), "Solar", "FINAL", 192] + [2] * 96
    values = generation(iter([[None] * 4 + labels, row]))
    assert values[times[95]] == 8 and len(values) == 96


def test_prices_exclude_duplicate_energy_weighted_series():
    row = ["01/01/2026", 24, 4, "N", "LZ_NORTH", "LZ", -5]
    header = ["Settlement Point Price"]
    data = prices(iter([header, row, [*row[:5], "LZEW", 100]]))
    assert data["north"] == {ends("Jan")[95]: -5}
    with pytest.raises(ValueError):
        prices(iter([header, row, row]))


def test_weather_uses_utc_and_all_three_valid_five_minute_reports():
    rows = [
        f"1 20260101 06{minute:02d} 0 0 0 0 0 {temp} 0 10 {flag}" + " 0" * 11
        for minute, temp, flag in [(5, 1, 0), (10, 2, 0), (15, 3, 1)]
    ]
    readings = weather(rows)
    assert average(readings, ends("Jan")[0], 0) == 2
    assert average(readings, ends("Jan")[0], 1) is None


def test_forecast_origin_has_no_future_observations():
    v = list(range(CONTEXT + 6))
    first, second = windows(v)
    assert first[0] == CONTEXT and first[1][-1] == CONTEXT - 1
    assert first[2] == [CONTEXT, CONTEXT + 1]
    assert second[0] == CONTEXT + 4
    v[CONTEXT] = None
    assert not list(windows(v))


def test_price_threshold_and_score_alignment():
    raw = [0] * 100
    raw[3] = 8
    raw[-5:] = [50, 70, 90, 101, 82]
    row = observation(raw, 98, [[70, 91, 104], [60, 82, 97]])
    assert row["target"] == 82 and row["yesterday"] == 8 and row["latest"] == 90
    assert row["trend"] == 105 and row["covered"]
    assert row["prior_ramp"] == 98
    result = crossings([row, {**row, "latest": 100}])
    assert result["events"] == result["eligible"] == 1
    assert result["p50_flag"]["misses"] == 1
    assert result["p90_flag"]["hits"] == 1
    with pytest.raises(ValueError):
        score({"sha256": "a"}, {"sha256": "b"})
    corrected = observation(raw, 98, [[100, 90, 80], [80, 60, 70]])
    assert corrected["chronos"] == 60 and corrected["width"] == 20
    assert corrected["reordered"] == 2 and corrected["endpoint_reordered"]
    with pytest.raises(ValueError):
        observation(raw, 98, [[10, 20, 30], [10, float("nan"), 30]])
