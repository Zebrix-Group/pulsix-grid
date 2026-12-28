# Chronos-2 pilot results

**Test solar in parallel with the existing viewer before considering a production change. Keep the latest price as the point baseline.** The model helped most when solar output changed quickly. Price spike detection missed too many events and raised too many false alarms for operational alerts.

The [protocol and inputs](README.md) cover 2,664 hourly origins per series across January, April, July and October 2026. Each of the 13,320 forecasts used only its own previous 72 hours. Weather, generation and prices were independent experiments. All metrics below are from archived observations. They assume instant data availability and include subsequent revisions. The [live research layer](../research/README.md) separately evaluates these weights against prospective observations. These benchmark scores do not enter its leaderboard.

## Thirty-minute mean absolute error

Lower is better. **Last** holds the latest reading steady. **Day ago** repeats yesterday's target. **Ramp** adds yesterday's change over the same half hour to the latest observation. This additional baseline was checked after the first run to help isolate gains beyond predictable daily motion. **Coverage** is the observed fraction inside the model's nominal 80% interval.

| Target | Last | Day ago | Ramp | Chronos-2 | Coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| ERCOT solar generation, MW | 1,068.35 | 1,712.86 | 457.83 | 424.88 | 81.31% |
| Monahans temperature, °C | 0.629 | 2.986 | 0.567 | 0.418 | 79.05% |
| Monahans irradiance, W/m² | 43.71 | 52.29 | 41.80 | 25.71 | 87.09% |
| North settlement price, $/MWh | **7.45** | 28.52 | — | 7.56 | 76.05% |
| West settlement price, $/MWh | **8.03** | 33.49 | — | 8.52 | 76.73% |

The viewer's separate damped price trend scored $8.01/MWh in North and $8.63/MWh in West. Chronos-2 beat that trend on MAE, but missed the stronger flat baseline. Its price RMSE was also worse than flat in both zones.

### Solar sensitivity

- Overall improvement was 60.2% against Last and 7.2% against Ramp. Ramp beat Chronos-2 in July (394 vs 416 MW). Chronos-2 beat Ramp in the other three sampled months.
- In the 666 midday forecasts per series (10:00 through 15:00 Central issue times), solar MAE was 673 MW versus 682 for Ramp and 728 for Last. Midday irradiance MAE was 58.9 W/m² versus 89.3 for Last. This reduces the effect of nighttime zeros.
- In a retrospective subset of 372 windows with an observed solar drop of at least 1 GW, solar MAE was 707 MW versus 1,149 for Ramp. This subset includes sunsets. It measures error conditional on a drop and cannot establish advance detection or identify weather as the cause.

### Price crossings at $100/MWh

Only windows starting below $100/MWh qualify. Each rule checks both quarter hours. The two zones can react to the same event.

| Zone | Eligible | Actual crossings | Trend hits / false alarms | Median hits / false alarms | Upper bound hits / false alarms |
| --- | ---: | ---: | ---: | ---: | ---: |
| North | 2,500 | 20 | 5 / 4 | 4 / 4 | 8 / 32 |
| West | 2,486 | 34 | 4 / 3 | 4 / 5 | 21 / 64 |

Using the upper bound caught 29 of 54 zone-window crossings with 96 false alarms. The median caught only 8 with 9 false alarms. More scarcity events and held-out seasons are needed to evaluate calibration. A zone-window count does not represent distinct grid incidents.

## Audit and next test

The model produced crossed quantiles at 39 of 26,640 steps, including 12 at the 30-minute endpoint. The scorer keeps the raw median and uses the minimum and maximum of the three predicted quantiles as interval bounds. It never uses realized values for this correction. No sampled window was discarded. The inference run used the pinned weights in [run_chronos.py](run_chronos.py), chronos-forecasting 3.0.0 and PyTorch 2.16.0+cpu. All five inference batches together took about 133 seconds on six CPU threads, excluding setup, data preparation and model loading.

Source file SHA-256 digests identify this data vintage. The publishers may replace these files.

| Source | SHA-256 |
| --- | --- |
| Monahans | `7f5bed1475a7cc0de8f1cfac396d22b558970c98965483457dad94dd54b50065` |
| Solar | `1ef660491d7ef8ebfa292cbfae3aced06e74714d71768019bde7c3fdb5170787` |
| Prices | `d404efb760bdcb79ff5406a8bb645c66d7a86b0e8832660a93b26e30e2e5eb17` |

Next, replay data as it actually arrived, test multi-station and forecast weather covariates against the univariate solar model, and score an untouched season. Estimating storm-specific losses still needs a no-storm baseline and independent production evidence. These scores do not establish reserve requirements or trading performance.
