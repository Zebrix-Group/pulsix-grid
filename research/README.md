# Pulsix Grid AI Forecast · research mode

[Open the live layer](https://pulsixenergy.ai/grid/map/?ai=1) or choose **Layers → AI Forecast** in any market in Live mode. Pick a source and delivery hour. **Show plants** filters regional infrastructure by technology. The MW values describe the selected market. Plant ownership, individual output, curtailment and outages cannot be inferred from this view.

## What is compared

ERCOT runs at minute 30 of each UTC hour. The other six markets share a separate worker at minute 40. For each issue it forecasts the next three complete hours. For example, an issue at 15:30 Central targets the hours ending at 17:00, 18:00 and 19:00 Central. Archive timestamps are UTC epoch milliseconds. The actual issue time, source timestamps and input cutoff are separate. The viewer flags issues older than 90 minutes.

### Model comparison

The leaderboard runs separate forecasts from [Google TimesFM 2.5 200M](https://huggingface.co/google/timesfm-2.5-200m-transformers/tree/5a9806b9b291fad9233b5249d88263f1846304d3) and [Amazon Chronos-Bolt Small](https://huggingface.co/amazon/chronos-bolt-small/tree/a910a04544e1ca518777f0ebc30f0ca2a0ea08bb) alongside both Chronos-2 runs. See the [pinned model loader](models.py). The checkpoints have Apache-2.0 model cards. Model weights are downloaded separately and are outside this repository's license.

All models use the same historical window, power observations, issue cutoff, delivery windows, nonnegative output rule and regional solar limits. TimesFM uses its point output and Chronos-Bolt uses the median. Both operate on each power series alone. They linearly interpolate missing inputs within the history available at issue, using the nearest available endpoint at an edge. Chronos-2 handles missing observations natively. Only the Chronos-2 weather run has weather covariates. All model predictions are independent. No averaging across models is performed.

A new competitor must have a recorded forecast for the original issue to enter a ranked comparison. The seven-day board uses only common hours with all currently participating models. Earlier forecasts stay in the archive. No scores use a later replay of an old issue. The CSV includes TimesFM and Bolt predictions, signed errors and checkpoint revisions. An empty cell indicates the prediction, revision or actual was unavailable.

### ERCOT

| Series | Method |
| --- | --- |
| Chronos-2 | Pinned [Amazon Chronos-2 weights](https://huggingface.co/amazon/chronos-2/tree/915ec4364a8c2ad819c5cbfaf17fb092943969b0). Independent five-minute series, 24 hours of context, no training, no cross-learning. Hourly predictions average twelve nonnegative five-minute medians. |
| Chronos-2 + weather | Same setup with Texas temperature, wind and cloud cover as known covariates. Weather data available at issue time only. |
| Last reading | Hold the last observed sample constant. This simple comparator can predict sunshine after sunset. |
| ERCOT | [Combined wind and solar](https://www.ercot.com/gridmktinfo/dashboards/combinedwindandsolar) short-term wind and photovoltaic forecasts (STWPF and STPPF) as retrieved at issue. Potential can differ from actual dispatch. Missing operator forecasts stay null. Demand is not a proxy for other fuels. |
| Actual | First complete set observed by the worker of twelve [ERCOT fuel mix](https://www.ercot.com/gridmktinfo/dashboards/fuelmix) samples in the interval (start, end]. Their arithmetic mean estimates hourly MW. Preliminary readings may change and are unsuitable for settlement. |

Solar, wind, natural gas, coal and lignite, nuclear, hydro and other generation constitute the total. Charging and discharging are separate positive magnitudes. Net storage is excluded to avoid double counting. Each target including total is modeled independently. Component forecasts need not sum to the total. All models cap each solar prediction at ERCOT monthly solar capacity times the mean of `clamp(3.5 × sin(solar elevation), 0, 1)` across seven forecast locations. This heuristic limits unrealistic evening extrapolation. It has no measured skill guarantee. At night compare the models with daylight-only subsets as well.

Weather inputs pair the seven Texas [NWS grid points](../forecast.py) with nearby [NOAA Aviation Weather Center METAR](https://aviationweather.gov/data/api/) observations. Air temperature is in °C, wind in km/h and cloudiness in percent. Cloud categories are approximate fractions of sky cover. Reports are carried forward at most 90 minutes. Each future sample uses the hourly forecast covering that sample. Statewide means give equal weight to available sites. The weather run requires at least three paired locations and 80% history coverage per feature. The other comparisons can run without it. Station coverage and NWS publication times are archived. These samples do not describe every generating site.

### Six additional markets

Each experiment uses hourly [U.S. Energy Information Administration Form EIA-930](https://www.eia.gov/electricity/930-content/about.html) generation, demand and day-ahead demand forecasts. One MWh over one hour equals one MW on average. Fuel data usually arrive the following day. The panel shows both the issue time and the last generation hour used. The operator and model can have different information and lead times. Compare scores within the same market and series.

| Market | EIA respondents | Additional operator comparisons |
| --- | --- | --- |
| [MISO](https://pulsixenergy.ai/grid/map/?region=miso&ai=1) | MISO | WindSolar wind and solar |
| [SPP](https://pulsixenergy.ai/grid/map/?region=spp&ai=1) | SWPP and SWPW | MTRF wind and solar |
| [PJM](https://pulsixenergy.ai/grid/map/?region=pjm&ai=1) | PJM | None. No Data Miner data or derivatives |
| [CAISO](https://pulsixenergy.ai/grid/map/?region=caiso&ai=1) | CISO | OASIS day-ahead wind and solar across NP15, SP15 and ZP26 |
| [NYISO](https://pulsixenergy.ai/grid/map/?region=nyiso&ai=1) | NYIS | None |
| [ISO-NE](https://pulsixenergy.ai/grid/map/?region=isone&ai=1) | ISNE | None |

For earlier input cutoffs and direct report coverage, see [five-minute trials](INTERVALS.md). Those results remain separate from the public experiment.

The [adapter](regions.py) requires matching hour ends for every required stream and respondent. Total sums positive non-storage generation. Co-located wind and solar are grouped with their respective technologies. Intermittently reported fuels enter other generation. Oil and geothermal have distinct series where consistently available. MISO, SPP and ISO-NE can also show charging and discharging derived from signed net battery flows, plus pumped storage for ISO-NE. Net readings can hide simultaneous charging and discharging. Missing optional series are omitted. Operator coverage can differ from the EIA footprint, especially for SPP. Day-ahead demand is compared only to demand.

All model variants use 36 hourly samples through the same generation cutoff, including for demand. A series needs its last sample and at least 30 observations. A gap exceeding 42 hours suspends publication. Chronos-2 forecasts through the reporting delay before selecting the three prospective hours. The weather variant uses available METAR observations through the last full hour, then NWS forecasts at the midpoint of each future hour. Each region has seven station pairs and the same minimum coverage rules as Texas. Solar predictions are zeroed during full darkness at all sampled locations. There is no regional capacity cap. Outputs are experimental and can diverge substantially from physical production.

## Leaderboard and analysis

The seven-day leaderboard compares **the first full delivery hour only** on the same completed cases per source. Lower mean absolute error in MW ranks first. The count includes only rows with all modeled forecasts, the last reading, a complete actual and the matching operator forecast where the experiment includes one. An absent operator observation for a supported series disqualifies the hour. Other series compare both models and persistence. An empty board means there is no matched evidence yet. Ties and small samples do not establish superiority. Missing and late reports can bias comparisons. The [historical benchmark](../benchmarks/RESULTS.md) used a different cadence and horizon and never contributes to live scores.

The [public snapshot](https://pulsixenergy.ai/grid/map/api/research/ercot) exposes three targets, up to 24 prior first-hour comparisons and the board. Reading the snapshot does not start a model job. Replace `ercot` in that URL with `miso`, `spp`, `pjm`, `caiso`, `nyiso` or `isone` for another market. Each market has a separate archive prefix. The private versioned archive retains full issues under `ercot-v1/issues/YYYY/MM/DD/HH.json`, observations under `actuals/` keyed by delivery end, and matched records under `comparisons/` keyed by issue hour with a 1, 2 or 3 suffix. The worker uses create-only writes for these records. A separate rolling index and snapshot are replaceable. The archive is outside the public web root. No private building, meter or restricted market data enters the pipeline.

Each issue preserves the model revision, exact model inputs, covariates, input cutoff, issue time, retrieval time, available operator timestamps and predictions. For EIA the worker records retrieval times, since publication timestamps are unavailable. Actuals retain the samples and first observation time. The join preserves the original ISO and model forecasts across retries. Missing outcomes remain unscored. Prolonged provider outages can leave permanent gaps outside the live feed history.

## Forecast history

Use `?models=1&region=texas` for ERCOT or `?models=1&region=caiso&trial=caiso` for the separate California experiment. The model page refreshes every five minutes. Select a time on the chart or use the arrow keys. The CSV includes UTC timestamps, actual MW, selected forecasts and signed error in MW. Positive errors mean overprediction.

The snapshot's `timeline` holds up to seven days of issue times, input cutoffs and all three delivery hours, plus available observations. Observed history can precede the first forecast. Scoring remains prospective. An interval feed needs twelve consecutive readings for an hourly actual. The saved outcome takes precedence over later revisions. A blank value means unavailable. The first, second and third full-hour filters hold forecast horizon constant. Latest chooses the most recent eligible issue before the delivery hour started.

The seven-market view sums only complete series for the same UTC delivery hour. Each forecast sum also requires the same horizon across all seven markets. Its issue time is the latest constituent issue and its cutoff is the earliest constituent input cutoff. This footprint excludes areas outside these markets. Delayed EIA data can leave a gap before the newest forecasts. The California trial is excluded from this sum to avoid double counting.

## Run without AWS

Use the isolated Python 3.13 CPU environment and exact dependencies in the [benchmark guide](../benchmarks/README.md#local-cpu-run). No historical spreadsheets are needed. From the repository root, use that environment's Python for the following commands.

```sh
python -m research.local
# With EIA_API_KEY in your local environment, choose one region or all seven.
python -m research.local --region miso
python -m research.local --region all --competitors
# Repeat once per hour with the same .cache directory. After observations arrive, run
python -m research.export .cache/research/ercot-v1/comparisons > .cache/comparisons.csv
```

The first local run downloads the pinned model. Use `--competitors` on every cycle to include both additional models. Use a fresh archive for a new local comparison to avoid reusing a previous issue for the same hour. It reads the live public sources and writes the local preview to `.cache/research-ercot.json`. Use the [regular viewer](../README.md) to inspect it. Only run one writer per archive. The exporter also accepts an authorized offline copy of the comparisons directory. It emits one row per source, issue and target with UTC times, lead minutes, MW and signed errors computed as prediction minus observation. Missing values stay blank. Separate horizons before scoring.

## Hosting and contributions

The ERCOT worker entry point is `research.worker.handler`. It runs on Linux x86-64 with Python 3.13 and boto3. Both workers need `research/runtime.py`, `forecast.py`, `readings.py` and `market_data.py` along with the model, engine, archive and worker modules. Keep the workers separate from the viewer. Its private runtime ZIP contains CPU dependencies at the root and the pinned model config and safetensors under `weights/`. With `GRID_COMPETITORS=1`, include `research/models.py` and add each pinned config and safetensors file under `bolt/` and `timesfm/` in the private runtime ZIP. Package no account adapters. Test a private `{"validate":true}` invocation before scheduling. Configure `ARTIFACTS`, `RUNTIME_KEY`, `RUNTIME_VERSION`, `RUNTIME_SHA` (SHA-256 hex) and `ARCHIVE`. The worker streams the pinned archive to temporary storage while checking its digest. It extracts into a staging directory and reuses the completed installation across warm calls. Linux cache hints release processed file ranges. It needs read access to one runtime version and read/write access to the research objects. Use an encrypted, versioned private bucket. Schedule one writer per experiment. The regional entry point is `research.worker.regional_handler`. Include `eia.py`, `market_data.py`, `miso.py`, `spp.py`, `markets.json` and all six corresponding market JSON profiles. Supply a server-side EIA_API_KEY. A private invocation with `{"validate":true}` runs inference without writes. The map role needs only GetObject for the seven explicit `public/<market>.json` snapshots in `GRID_RESEARCH_BUCKET`. Without this configuration the hosted route returns 404. See [interval hosting](INTERVALS.md#interval-hosting) for the optional eighth snapshot.

For a new model, start a separate experiment version, isolate model dependencies, persist the information available at issue, and add tests for delayed data, missing values, duplicate issues and aligned horizons. Keep fixtures synthetic. The repository license covers the code. Check the [model license](https://huggingface.co/amazon/chronos-2), [ERCOT terms](https://www.ercot.com/help/terms) and provider notices before redistributing data. Research output must not be used for dispatch, trading or automated controls.
