import json

import pytest

import forecast as f
import weather

DATE = "2026-11-01T00:00:00-05:00"
START = f.stamp(DATE)
H = f.HOUR


def test_fall_back_forecasts_are_distinct_and_ignore_actuals():
    a = f.stamp("2026-11-01T01:00:00-05:00")
    b = f.stamp("2026-11-01T01:00:00-06:00")
    assert b - a == H

    def feed(url):
        if url.startswith(f.NWS):
            raise OSError
        if "supply-demand" in url:
            return json.dumps(
                {
                    "lastUpdated": DATE,
                    "data": [
                        {"epoch": a, "forecast": 1, "demand": 37000},
                        {"epoch": b, "forecast": 0, "demand": 1234},
                    ],
                    "forecast": [{"epoch": b, "forecastedDemand": 39000}],
                }
            )
        return json.dumps(
            {
                "lastUpdated": DATE,
                "currentDay": {
                    "data": {"first": {"epoch": a, "stwpf": 12000, "stppf": 0, "actualSolar": 500}}
                },
                "nextDay": {"data": {"second": {"epoch": b, "stwpf": -1, "stppf": False}}},
            }
        )

    d = f.outlook(START / 1000, feed, weather.ERRORS)
    assert d["hours"][:2] == [
        {"end": a, "demand": 37000, "wind": 12000, "solar": 0},
        {"end": b, "demand": 39000, "wind": None, "solar": None},
    ]
    assert not d["sites"] and len(d["hours"]) == 25


def test_nws_units_and_half_open_intervals():
    def field(unit, duration, value):
        return {"uom": unit, "values": [{"validTime": DATE + "/" + duration, "value": value}]}

    d = f.location(
        "Austin",
        {
            "properties": {
                "updateTime": DATE,
                "temperature": field("wmoUnit:degC", "PT1H", 0),
                "windSpeed": field("unexpected", "PT2H", 14),
                "windGust": field("wmoUnit:km_h-1", "PT1H30M", 50),
                "probabilityOfThunder": field(None, "P1DT2H", 0),
                "skyCover": field("wmoUnit:percent", "P1D", 101),
            }
        },
        [START + H, START + 2 * H],
        START,
    )
    assert d["temperature"] == [0, None]
    assert d["windSpeed"] == d["skyCover"] == [None, None]
    assert d["windGust"] == [50, None]
    assert d["probabilityOfThunder"] == [0, 0]


def test_partial_feeds_and_total_failure():
    def read(url):
        if url.endswith(f.SITES["Austin"][0]):
            return json.dumps({"properties": {"updateTime": DATE}})
        raise OSError()

    data = f.outlook(START / 1000, read, weather.ERRORS)
    assert len(data["sites"]) == 1
    assert data["hours"][0]["demand"] is None
    with pytest.raises(ValueError):
        f.outlook(START / 1000, lambda url: b"{}", weather.ERRORS)


def test_old_or_future_publications_are_rejected():
    for now in [START + 4 * H, START - H]:
        with pytest.raises(ValueError):
            f.grid({"lastUpdated": DATE}, False, now)
    with pytest.raises(ValueError):
        f.location("Austin", {"properties": {"updateTime": DATE}}, [], START + 19 * H)
    with pytest.raises(ValueError):
        f.stamp("2026-01-01T00:00:00")
