# Storm impact outlook

Open [National → Radar](http://127.0.0.1:4178/?region=national&radar=1), then **Solar exposure → Grid impact · 30 min**. On a phone, open **Solar & layers** first. Opening the outlook returns playback to the latest scan. Choose the selected fleet or an individual market. All clocks are UTC. Weather and market reports arrive independently.

## What would the grid need to replace?

The [motion model](WEATHER.md#radar-and-solar) projects strong radar cells to six five-minute endpoints. It holds unmatched cells in place. A site can enter and leave a storm. Overlapping echoes count a site once at each snapshot. The map's arrival list instead counts first crossings and can include brief exposures between snapshots. A missing radar cell can hide exposure, even if the rest of the mosaic is available.

1. Approximate clear-sky output for each exposed site using its EIA solar nameplate and the [Haurwitz horizontal irradiance model](https://pvlib-python.readthedocs.io/en/stable/reference/generated/pvlib.clearsky.haurwitz.html). With solar elevation sine `s`, use `min(1, 1.098 × s × exp(−0.059 / s))` times nameplate MW above 5° elevation and zero below. This simple proxy omits tracking, panel tilt, temperature, clipping details, local shading, curtailment and technology differences.
2. Choose a hypothetical **25%, 50% or 75%** reduction from that clear-sky baseline under echoes ≥35 dBZ. These are sensitivity settings. Radar alone cannot establish irradiance or prove lost production. The middle setting has no special statistical meaning.
3. Sum lost MW per snapshot and integrate the scan-to-30-minute curve with the trapezoidal rule for MWh. The change in modeled loss between snapshots is the five-minute replacement ramp. A loss rising from 20 to 35 MW implies 15 MW of additional supply or equivalent load reduction, assuming all else stays constant. Negative ramps indicate a release of replacement supply. National totals net across the selection and ignore interchange limits. Inspect each market separately. Dispatch, storage, native load, other generators and deliverability determine actual balancing requirements.
4. Suppress the scenario for missing history, an empty mosaic, a future scan or a scan older than 15 minutes. A valid overnight zero has a different meaning from unavailable data. No control commands are generated.

## Wholesale price watch

The watch queries one of ERCOT, MISO or SPP only while the dialog is open. It uses the existing public market routes. Market coverage and the different reserve definitions are described in [MISO](MISO.md), [SPP](SPP.md) and the [ERCOT dashboard](https://www.ercot.com/gridmktinfo/dashboards). Reserve observations expire after 15 minutes. No assumption equates reported reserves with available replacement supply.

The latest price is a persistence baseline. For the trend stress case, use the last three consecutive real-time intervals, 15 minutes in ERCOT and five minutes in MISO and SPP. At step `k`, the projected price is the latest price plus `(latest − two intervals ago) / 2 × (1 − 0.5^k)`. Prices can be negative. Failed reports, incomplete histories, future observations or latest prices older than one reporting interval plus five minutes cannot trigger a projection. Only the day-ahead price for the hour ending at or immediately after the 30-minute target is eligible.

The illustrative $100/MWh level is a configurable code constant, independent of any operator threshold. **High now** reflects a reported price. **By** marks a possible future trend crossing. **High DA** marks a high day-ahead price for the target hour. No indicator measures the probability of a spike or attributes it to solar loss. This is a research baseline for comparison with future forecasts.

## Reproduce the checks

Run these from the repository root with the national inventory prepared. The following Python example downloads four fixed [NOAA MRMS](https://registry.opendata.aws/noaa-mrms-pds/) scans per date into the ignored cache. Keep bulk archives outside the public service. The live HTTP route continues to reject old timestamps.

```python
from datetime import UTC, datetime
from pathlib import Path
from time import sleep
from radar import frame

for day in (25, 26, 27):
    at = int(datetime(2026, 12, day, 18, tzinfo=UTC).timestamp())
    for offset in (-10, 0, 15, 30):
        stamp = at + 60 * offset
        path = Path(".cache") / f"{stamp}.mrms"
        if not path.exists():
            path.write_bytes(frame(stamp))
            sleep(1)
```

```sh
node --experimental-strip-types evaluate-impact.mjs radar 2026-12-25T18:00Z 2026-12-26T18:00Z 2026-12-27T18:00Z
```

The results below were scored on the Iowa State N0R composite, the radar source before December 29, 2026. They have not been repeated on MRMS. With the November 2026 inventory and three 18:00 UTC starts, compare the predicted footprint against subsequent ≥35 dBZ site observations. Persistence keeps the entire starting footprint fixed. Each site at each start counts separately.

| Lead   | Observed | Predicted | Hits | False alarms | Misses | Persistence hits / predictions |
| ------ | -------: | --------: | ---: | -----------: | -----: | -----------------------------: |
| 15 min |      108 |        70 |   42 |           28 |     66 |                        28 / 71 |
| 30 min |      108 |        98 |   38 |           60 |     70 |                        23 / 71 |

These small samples evaluate radar exposure only. Validation of lost MW needs metered plant production and an independently validated counterfactual. Balancing validation requires aligned system and dispatch data.

For price evaluation, save the JSON array at `prices.series.rt` from the corresponding local API to an ignored file. Each entry is an interval-end Unix timestamp in milliseconds and a location-to-price object. Use only reports you can process for this purpose.

```sh
node --experimental-strip-types evaluate-impact.mjs prices texas .cache/ercot-prices.json
```

The evaluator uses three past intervals and requires complete subsequent observations through 30 minutes. It reports mean absolute error against holding the latest price flat and counts upward threshold crossings. One short check on December 28 UTC produced ERCOT errors of $2.23 versus $2.14/MWh over 720 overlapping location windows and MISO errors of $2.98 versus $2.61/MWh over 24 windows. SPP had insufficient history. No actual upward crossings occurred in these samples. The trend case failed to beat persistence here. Treat it as a scenario. Test models on multiple seasons with held-out storm and scarcity periods, using only information available at issue time, before enabling any operational alerts.
