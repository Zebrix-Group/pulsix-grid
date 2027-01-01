"""No network or data required."""

from datetime import UTC, datetime

from research import engine
from research.solar_clearsky import FLEET, clearsky_persistence, interval_potential, potential


def ms(s):
    return int(datetime.fromisoformat(s).replace(tzinfo=UTC).timestamp() * 1000)


def test_potential_is_zero_at_night_and_bounded():
    assert potential(ms("2027-01-01T06:00")) == 0
    noon = potential(ms("2026-12-31T18:00"))
    assert 0.5 * sum(mw for *_, mw in FLEET) < noon <= sum(mw for *_, mw in FLEET)


def test_clearsky_persistence_holds_index_and_follows_sunset():
    # Dec 31, 2026: 22,389 MW at 3:30 PM CT (21:30 UTC); ERCOT solar averaged ~12 GW over 4-5 PM CT.
    t0 = ms("2026-12-31T21:30")
    assert abs(clearsky_persistence(22389, t0, [t0])[0] - 22389) < 1
    he17 = [ms("2026-12-31T23:00") - j * 300000 for j in range(12)]
    forecast = sum(clearsky_persistence(22389, t0, he17)) / 12
    assert forecast < 16000  # the Chronos-2 weather model forecast 19,408 MW
    assert interval_potential(ms("2026-12-31T23:00")) < interval_potential(ms("2026-12-31T22:00"))


def test_legacy_envelope_does_not_bind_in_the_sunset_hour():
    he17 = [ms("2026-12-31T23:00") - j * 300000 for j in range(12)]
    ceiling = sum(engine.solar_envelope(t, 40812) for t in he17) / 12
    assert ceiling > 25000


def test_low_sun_falls_back_to_level():
    t0 = ms("2026-12-31T13:05")  # before sunrise
    assert clearsky_persistence(5.0, t0, [t0 + 300000]) == [5.0]
