"""Capacity-weighted clear-sky solar shape and clear-sky-index persistence. Pure Python, UTC epoch ms, MW.

Why: the ercot-v1 solar ceiling (engine.solar_envelope) multiplies the sine of sun elevation by 3.5, so it equals
full capacity whenever the sun is above ~16.6 degrees at the seven city points. On Dec 31, 2026 it allowed ~29.5 GW
for 4-5 PM CT while ERCOT solar produced ~12 GW, so it could not stop the Chronos models from carrying the 3:30 PM
level (22.4 GW) into the sunset hour. This module gives a physically shaped alternative: the observed clear-sky index
is held and multiplied by the fleet's clear-sky shape, so sunset and sunrise ramps follow geometry.

FLEET holds 16 capacity-weighted points aggregated from public EIA-860M (Nov 2026) ERCOT utility-scale PV
(lat, lon, MW AC); every plant's capacity is assigned to its nearest point (34.4 GW in total). Clear-sky GHI uses Haurwitz; single-axis trackers are approximated by GHI / sqrt(cos zenith).
The full pvlib engine lives in Zebrix-Group/pulsix-trading-desk-runner intel/solar.
"""

import math
from datetime import UTC, datetime

FLEET = [
    (29.274, -95.940, 4778),
    (31.851, -97.004, 3734),
    (33.439, -95.387, 3509),
    (31.018, -97.107, 3384),
    (31.099, -102.320, 2254),
    (33.067, -95.834, 1209),
    (32.120, -102.730, 1482),
    (33.004, -101.016, 2049),
    (32.977, -99.766, 1877),
    (31.580, -102.481, 1118),
    (34.449, -101.801, 1100),
    (31.009, -103.061, 1291),
    (33.331, -97.280, 1425),
    (32.043, -99.171, 831),
    (27.796, -99.189, 3004),
    (31.392, -99.990, 1407),
]


def elevation(t, lat, lon):
    """Approximate solar elevation in degrees (same equation-of-time/declination terms as solar_envelope)."""
    dt = datetime.fromtimestamp(t / 1000, UTC)
    day = (dt - datetime(dt.year, 1, 1, tzinfo=UTC)).total_seconds() / 86400
    r = math.pi / 180
    b = (360 / 365) * (day - 80) * r
    eq = 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)
    dec = 23.44 * r * math.sin(b)
    h = ((day % 1) * 360 - 180 + lon + eq / 4) * r
    s = math.sin(lat * r) * math.sin(dec) + math.cos(lat * r) * math.cos(dec) * math.cos(h)
    return math.degrees(math.asin(max(-1.0, min(1.0, s))))


def output_per_mw(t, lat, lon):
    """Clear-sky AC output per MW (0..1) for a tracking plant; 0 below the horizon."""
    e = elevation(t, lat, lon)
    if e <= 0:
        return 0.0
    cz = math.sin(math.radians(e))
    ghi = 1098 * cz * math.exp(-0.057 / cz)
    return min(1.0, 1.1 * ghi / 1000 / math.sqrt(max(cz, 0.05)))


def potential(t, fleet=FLEET):
    """Fleet clear-sky potential in MW at instant t."""
    return sum(mw * output_per_mw(t, lat, lon) for lat, lon, mw in fleet)


def interval_potential(end, minutes=5, fleet=FLEET):
    """Mean potential over the interval ending at 'end' (5 sub-samples)."""
    step = minutes * 60000 / 5
    return sum(potential(end - step * (i + 0.5), fleet) for i in range(5)) / 5


def clearsky_persistence(y0, t0, targets, fleet=FLEET, floor=0.03):
    """Hold the clear-sky index observed at t0 (interval ending) and scale by the fleet shape at each target.
    When the sun is too low at t0 (potential < floor x peak), return the level held (no reliable index)."""
    p0 = interval_potential(t0, fleet=fleet)
    peak = sum(mw for _, _, mw in fleet)
    if p0 < floor * peak:
        return [float(y0)] * len(targets)
    k = max(
        0.0, y0 / p0
    )  # FLEET covers the largest 16 points only, so k is a ratio, not a physical index
    return [k * interval_potential(t, fleet=fleet) for t in targets]
