# Chronos-2 benchmark for Texas

This experiment forecasts individual historical series at 15 and 30 minutes. The [results](RESULTS.md) score the 30-minute endpoint and check both intervals for upward price crossings. The benchmark files stay offline. The [live research layer](../research/README.md) runs a separate prospective experiment.

## Inputs

Run from the repository root. Create the ignored `.cache` directory and save the three public files with the names below. Use the source reports under their respective terms. Keep them out of git.

| Local name | Source | Data used |
| --- | --- | --- |
| `.cache/c2solar.xlsx` | [ERCOT 2026 fuel mix](https://www.ercot.com/files/docs/2026/02/09/IntGenbyFuel2026.xlsx) · [report index](https://www.ercot.com/gridinfo/generation) | Solar energy by interval. Multiply MWh by four to get mean MW over 15 minutes. |
| `.cache/c2price.zip` | [ERCOT historical real-time load zone and hub prices](https://www.ercot.com/mp/data-products/data-product-details?id=np6-785-er) · [2026 ZIP used here](https://www.ercot.com/misdownload/servlets/mirDownload?doclookupId=1315534707) | Settlement point type LZ for LZ_NORTH and LZ_WEST only. The archive ID can change as the year is updated. |
| `.cache/c2west.txt` | [NOAA USCRN Monahans 6 ENE](https://www.ncei.noaa.gov/pub/data/uscrn/products/subhourly01/2026/CRNS0101-05-2026-TX_Monahans_6_ENE.txt) · [field definitions](https://www.ncei.noaa.gov/pub/data/uscrn/products/subhourly01/README.txt) | Air temperature in °C and quality-flag-zero solar irradiance in W/m². Average three five-minute readings per quarter hour. |

The loader checks daily solar totals, validates unique market intervals and aligns UTC observations with Central delivery interval ends. It refuses clock-change months. Missing inputs or outcomes exclude that window from every comparator for that series. The original Austin station had long gaps in air temperature, so both weather series use Monahans. One station cannot represent statewide cloud cover.

## Local CPU run

Use a separate environment. A first run downloads the [pinned Amazon model](https://huggingface.co/amazon/chronos-2/tree/915ec4364a8c2ad819c5cbfaf17fb092943969b0) config and safetensors weights. Only model files travel over the network during inference setup. Set `HF_HUB_OFFLINE=1` after caching the model to run offline.

```sh
uv venv --python 3.13 .cache/chronos-env
uv pip install --python .cache/chronos-env/bin/python torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
uv pip install --python .cache/chronos-env/bin/python chronos-forecasting==3.0.0 transformers==5.27.1 openpyxl==3.1.5 numpy==2.5.5 pandas==3.1.2
.cache/chronos-env/bin/python benchmarks/texas.py
.cache/chronos-env/bin/python benchmarks/run_chronos.py
.cache/chronos-env/bin/python benchmarks/score.py
```

The scripts write `chronos-input.json`, `chronos-output.json` and `chronos-scores.json` under `.cache`. The scores include source digests, runtime versions, MAE, RMSE, interval coverage, mean interval width and price alert counts. Rerun preprocessing and inference together if source files change. No cloud resources are needed.

## Protocol

- Evaluate January, April, July and October 2026 separately. Start at midnight on day four of each month, then issue forecasts hourly. Inputs are 288 prior quarter hours ending at the issue time. Each series is an independent task with cross-learning disabled. No tuning, external covariates or future prices enter inference.
- Compare the forecast median with holding the latest reading and using the same target interval one day earlier. Compare prices with the [current trend scenario](../IMPACT.md) and other targets with yesterday's change added to today's latest observation. Report the empirical fraction of targets between the 10th and 90th percentiles. The nominal coverage is 80%. For crossed quantiles, retain the raw median and use the outermost of the three predictions as bounds.
- For prices beginning below $100/MWh, flag a potential crossing if either forecast step reaches that level. Score the median, upper quantile and current trend separately. An upper quantile crossing is a screening rule, not a calibrated probability. The hourly sample skips half of each hour, and one event can affect both zones.
- Archive values can include revisions and publication delays. This is a historical simulation assuming immediate availability. A production evaluation needs actual issue-time vintages and an untouched evaluation period. The solar target is total ERCOT output. Establishing storm losses requires a separate counterfactual with independent plant observations.
