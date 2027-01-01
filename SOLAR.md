# Solar first-delivery-hour review (Dec 29, 2026 – Jan 1, 2027)

This review covers the ercot-v1 solar results and their root cause. `benchmarks/solar_first_hour.py` reproduces the table from a read-only copy of the ercot-v1 archive. `research/solar_clearsky.py` adds a pure-Python, capacity-weighted clear-sky shape. This branch does not change the live research engine or its schedule.

| Window (first delivery hour) | n | ERCOT | Chronos-2+weather | 75/25 blend | Chronos-2 | Bolt | TimesFM |
|---|---:|---:|---:|---:|---:|---:|---:|
| Reported HE10–16 (9 AM–4 PM CT) | 20 | 1,278.85 | 1,690.45 | 1,100.915 | | | |
| **Reproduced HE10–16** | 20 | 1,278.86 | 1,690.45 | 1,100.92 | 1,939.12 | 2,284.83 | 2,028.85 |
| Reported HE17–18 (4–6 PM CT) | 6 | 619 | 3,457.10 | 1,291.03 | | | |
| **Reproduced HE17–18** | 6 | 619.01 | 3,457.12 | 1,291.06 | 2,709.24 | 1,669.25 | 4,873.33 |
| Fresh: all days Dec 28–Jan 1, HE17–18 | 8 | 675.97 | 3,686.63 | 1,354.73 | 3,080.76 | 1,475.63 | 4,303.76 |
| Fresh: 2nd delivery hour, HE10–16 | 21 | 1,280.74 | 4,445.73 | 1,644.99 | 4,109.67 | 3,885.81 | 5,578.52 |
| Fresh: 3rd delivery hour, HE10–16 | 21 | 1,204.03 | 6,417.21 | 2,055.60 | 6,089.00 | 4,981.33 | 8,647.52 |

The archive ends with issue hour 04 UTC on Jan 1, so there are no Jan 1 daylight hours yet. Small differences (≤0.03 MW) come from rounding in the original. "Fresh" rows use every record available in the snapshot.

**Same targets, new engine** (walk-forward weights; holdout days never used for fitting):

| Set | n | ERCOT | Chronos-2+weather | 75/25 | **New engine** |
|---|---:|---:|---:|---:|---:|
| HE10–16, Dec 29–31 | 20 | 1,279 | 1,690 | 1,101 | **983** (−23% vs ERCOT, −11% vs 75/25) |
| HE17–18, Dec 29–31 | 6 | **619** | 3,457 | 1,291 | 867 |
| Holdout only, Dec 30–31, HE10–18 | 17 | 979 | 2,226 | 1,116 | **691** |

## Dec 31, 2026, 4–5 PM CT (HE17): the +7,473 MW miss

Issue: hour 21:00 UTC record, data cutoff 21:30 UTC (3:30 PM CT), issued 21:31 UTC. Target: HE17 CT (22:00–23:00 UTC).

| Source | HE17 MW | Error vs Pulsix actual 11,935 |
|---|---:|---:|
| ERCOT STPPF (dashboard) | 12,507 | +572 |
| Chronos-2 (no weather) | 18,993 | +7,058 |
| **Chronos-2 + weather** | **19,408** | **+7,473** |
| Chronos-Bolt | 16,365 | +4,430 |
| TimesFM 2.5 | 21,373 | +9,437 |
| Hold last (22,397) | 22,397 | +10,462 |
| New engine (dynamic, 90% band 12,170–16,193) | 13,644 | +1,709 |

Root cause, in order of weight:
1. **The base model extrapolated the level, not the geometry.** The 5-minute solar series was flat at ~22.4 GW through 3:30 PM. Plain Chronos-2 with no weather inputs made the same mistake (+7,058 MW), and so did TimesFM and Bolt, so the weather inputs were not the main cause. The models get no solar-geometry input, only a 24-hour context (288 × 5 min) that starts at 3:35 PM the previous day. The only sunset they could learn from sits at the very edge of that context.
2. **The daylight ceiling did not bind.** `engine.solar_envelope` multiplies sin(elevation) by 3.5 and clips at 1, so at the seven equal-weight city points it equals full capacity whenever the sun is above ~16.6°. Its HE16–HE19 means on Dec 31 were 40,742 / **29,453** / 5,214 / 0 MW, with 40,812 MW of capacity. The HE17 forecast of 19,408 was under the 29,453 ceiling, so nothing limited it. In HE18 the ceiling did bind: Chronos-2, Chronos-2+weather and TimesFM all output exactly 5,214.377 MW for the 2-step target, against an actual of 1,304.
3. **The weather inputs added ~+415 MW through a sky-cover discontinuity.** Past sky cover comes from METAR (categorical FEW/SCT/BKN/OVC → 19/44/75/100%), and future sky cover comes from the NWS gridded forecast. At this issue the past-hour mean was 53.9% and the next-hour mean was 35.5%, a −18-point step at the cutoff that reads as "clearing". Across 27 daytime issues the average step is +0.07 points, so this is noise at a given issue rather than a systematic bias. Still, two different sources feed one covariate.
4. **Ruled out:**
   - Timezone and interval offsets: NP4-746 5-minute hourly means match NP4-745 hourly actuals at zero shift (MAE 7.9 MW, against ~400 MW at ±5 min), and the Pulsix fuel-mix "actual" also aligns best at zero shift. ERCOT STPPF keyed by hour-ending matches (HE17 12,507 ≈ 12,484 measured). The NWS future-covariate index starts at the current clock hour, which is correct.
   - Capacity normalization: 40,812 MW enters only the ceiling.
   - Weather-input timing: METAR uses a 90-minute look-back, and the NWS values are taken at the interval midpoint.
5. **Evaluation noise to know about:** the Pulsix "actual" comes from the ERCOT fuel-mix dashboard, and it differs from ERCOT's SCADA NP4-746 by ~200 MW MAE in daylight. For Dec 31 HE17 the two are 11,935 and 12,484 MW.

Fix direction, all built in `intel/solar`:
- forecast the clear-sky index rather than MW, so geometry carries sunset and sunrise;
- use capacity-weighted clear-sky potential from pvlib and EIA-860 as the physical shape and ceiling;
- anchor longer horizons on the latest ERCOT vintage corrected by its currently observed error;
- weight members dynamically by regime and horizon.

## Pure-Python clear-sky persistence (`research/solar_clearsky.py`)
Output of `benchmarks/solar_first_hour.py` on the same records:
- HE10–16: MAE **2,786.89** MW (ERCOT 1,278.86).
- HE17–18: MAE **1,839.14** MW (Chronos-2+weather 3,457.12).

On its own it is weak: a crude Haurwitz/tracker shape held 1.5–2.5 hours ahead loses to ERCOT. What it does show is that clear-sky-index scaling removes most of the sunset overshoot. Use it as a shape and ceiling, not as a standalone forecaster.

The full engine is in pulsix-trading-desk-runner `intel/solar`, on branch `nextgen-solar`. It uses pvlib and EIA-860 tracking, calibrates per region, and adds the ERCOT vintage members and dynamic weighting. On the same 20 midday targets it reaches **983** MW MAE, against 1,279 for ERCOT and 1,101 for the 75/25 blend.

## Recommended changes to ercot-v1, not made here
1. Replace `solar_envelope` with a capacity-weighted clear-sky potential, or at least remove the 3.5× saturation.
2. Give Chronos-2 the clear-sky potential as a known future covariate, and lengthen the solar context to 3 days or more.
3. Feed one sky-cover source to both the past and future covariates. For example, use NWS gridded values for both, or convert METAR to the same scale.
4. Score against ERCOT NP4-746 SCADA 5-minute data as well as the fuel-mix dashboard.

## Round 2 (runner PR #3, commits 4b4b5f1, 13e7748)
- The runner engine now uses NOAA HRRR weather. Open-Meteo is research-only.
- 90% intervals are calibrated with cross-fitted conformal: holdout coverage 0.78 → 0.91.
- Holdout MAE 816 → 791 MW and CRPS 591 → 565 (ERCOT-wide, mean over 5–180 min).
- GOES satellite features were tested and not kept. See intel/solar/README.md in the runner for the full tables.
