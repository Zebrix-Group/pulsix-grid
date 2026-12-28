# ERCOT AI Forecast · research mode

[Open the live layer](https://pulsixenergy.ai/grid/map/?ai=1) or choose **ERCOT → Layers → AI Forecast** in Live mode. Pick a source and delivery hour. **Show plants** filters Texas infrastructure by technology. The MW values are for the ERCOT system. Plant ownership, individual output, curtailment and outages cannot be inferred from this view.

## What is compared

The scheduled worker runs at minute 30 of each UTC hour. For each issue it forecasts the next three complete hours. For example, an issue at 15:30 Central targets the hours ending at 17:00, 18:00 and 19:00 Central. Archive timestamps are UTC epoch milliseconds. The actual issue time, source timestamps and input cutoff are separate. The viewer flags issues older than 90 minutes.

| Series | Method |
| --- | --- |
| Chronos-2 | Pinned [Amazon Chronos-2 weights](https://huggingface.co/amazon/chronos-2/tree/915ec4364a8c2ad819c5cbfaf17fb092943969b0). Independent five-minute series, 24 hours of context, no training, no cross-learning. Hourly predictions average twelve nonnegative five-minute medians. |
| Chronos-2 + weather | Same setup with Texas temperature, wind and cloud cover as known covariates. Weather data available at issue time only. |
| Last reading | Hold the last observed sample constant. This simple comparator can predict sunshine after sunset. |
| ERCOT | [Combined wind and solar](https://www.ercot.com/gridmktinfo/dashboards/combinedwindandsolar) short-term wind and photovoltaic forecasts (STWPF and STPPF) as retrieved at issue. Potential can differ from actual dispatch. Missing operator forecasts stay null. Demand is not a proxy for other fuels. |
| Actual | First complete set observed by the worker of twelve [ERCOT fuel mix](https://www.ercot.com/gridmktinfo/dashboards/fuelmix) samples in the interval (start, end]. Their arithmetic mean estimates hourly MW. Preliminary readings may change and are unsuitable for settlement. |

Solar, wind, natural gas, coal and lignite, nuclear, hydro and other generation constitute the total. Charging and discharging are separate positive magnitudes. Net storage is excluded to avoid double counting. Each target including total is modeled independently. Component forecasts need not sum to the total. Both Chronos variants cap each solar prediction at ERCOT monthly solar capacity times the mean of `clamp(3.5 × sin(solar elevation), 0, 1)` across seven forecast locations. This heuristic limits unrealistic evening extrapolation. It has no measured skill guarantee. At night compare the models with daylight-only subsets as well.

Weather inputs pair the seven Texas [NWS grid points](../forecast.py) with nearby [NOAA Aviation Weather Center METAR](https://aviationweather.gov/data/api/) observations. Air temperature is in °C, wind in km/h and cloudiness in percent. Cloud categories are approximate fractions of sky cover. Reports are carried forward at most 90 minutes. Each future sample uses the hourly forecast covering that sample. Statewide means give equal weight to available sites. The weather run requires at least three paired locations and 80% history coverage per feature. The other comparisons can run without it. Station coverage and NWS publication times are archived. These samples do not describe every generating site.

## Leaderboard and analysis

The seven-day leaderboard compares **the first full delivery hour only** on the same completed cases per source. Lower mean absolute error in MW ranks first. The count includes only rows with all modeled forecasts, the last reading, a complete actual and, for solar and wind, the corresponding ERCOT forecast. An empty board means there is no matched evidence yet. Ties and small samples do not establish superiority. Missing and late reports can bias comparisons. The [historical benchmark](../benchmarks/RESULTS.md) used a different cadence and horizon and never contributes to live scores.

The [public snapshot](https://pulsixenergy.ai/grid/map/api/research/ercot) exposes three targets, up to 24 prior first-hour comparisons and the board. Reading the snapshot does not start a model job. The private versioned archive retains full issues under `ercot-v1/issues/YYYY/MM/DD/HH.json`, observations under `actuals/` keyed by delivery end, and matched records under `comparisons/` keyed by issue hour with a 1, 2 or 3 suffix. The worker uses create-only writes for these records. A separate rolling index and snapshot are replaceable. The archive is outside the public web root. No private building, meter or restricted market data enters the pipeline.

Each issue preserves the model revision, exact model inputs, covariates, input cutoff, issue time, operator report timestamp and predictions. Actuals retain the samples and first observation time. The join preserves the original ISO and model forecasts across retries. Missing outcomes remain unscored. Prolonged provider outages can leave permanent gaps outside the live feed history.

## Run without AWS

Use the isolated Python 3.13 CPU environment and exact dependencies in the [benchmark guide](../benchmarks/README.md#local-cpu-run). No historical spreadsheets are needed. From the repository root, use that environment's Python for the following commands.

```sh
python -m research.local
# Repeat once per hour with the same .cache directory. After observations arrive, run
python -m research.export .cache/research/ercot-v1/comparisons > .cache/comparisons.csv
```

The first local run downloads the pinned model. It reads the live public sources and writes the local preview to `.cache/research-ercot.json`. Use the [regular viewer](../README.md) to inspect it. Only run one writer per archive. The exporter also accepts an authorized offline copy of the comparisons directory. It emits one row per source, issue and target with UTC times, lead minutes, MW and signed errors computed as prediction minus observation. Missing values stay blank. Separate horizons before scoring.

## Hosting and contributions

The optional worker entry point is `research.worker.handler`. It runs on Linux x86-64 with Python 3.13 and boto3. Package the research modules and `forecast.py` separately from the web viewer. Its private runtime ZIP contains CPU dependencies at the root and the pinned model config and safetensors under `weights/`. Configure `ARTIFACTS`, `RUNTIME_KEY`, `RUNTIME_VERSION`, `RUNTIME_SHA` (SHA-256 hex) and `ARCHIVE`. The worker checks the digest before extraction. It needs read access to one runtime version and read/write access to the research objects. Use an encrypted, versioned private bucket. Schedule one worker per archive. The map role needs only GetObject for `public/ercot.json` in `GRID_RESEARCH_BUCKET`. Without this configuration the hosted route returns 404.

For a new model, start a separate experiment version, isolate model dependencies, persist the information available at issue, and add tests for delayed data, missing values, duplicate issues and aligned horizons. Keep fixtures synthetic. The repository license covers the code. Check the [model license](https://huggingface.co/amazon/chronos-2), [ERCOT terms](https://www.ercot.com/help/terms) and provider notices before redistributing data. Research output must not be used for dispatch, trading or automated controls.
