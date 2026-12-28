# Direct generation intervals · trials

The hosted leaderboard continues to use ERCOT fuel mix and six separate EIA experiments. These trials test how much the reporting delay matters. They use the same forecast hours, model checkpoints and weather sites. Each operator has a separate history and separate scores. A short input history, preliminary readings and different fuel definitions can affect errors.

| Market | Input | Handling |
| --- | --- | --- |
| ERCOT | [Fuel mix](https://www.ercot.com/gridmktinfo/dashboards/fuelmix) | Existing five-minute production pipeline. Use the standard ERCOT command. |
| MISO | [Fuel mix](https://www.misoenergy.org/markets-and-operations/real-time--market-data/real-time-displays/) | Today and yesterday in fixed EST. Keep Other as reported and separate battery flows. |
| SPP | [Historical generation mix](https://portal.spp.org/pages/generation-mix-historical) | Sum market and self-scheduled MW for both SPP and SWPW. The first run has roughly two hours. Repeat at least hourly to accumulate a full day. |
| CAISO | [Today's Outlook supply](https://www.caiso.com/todays-outlook/supply) | Dated Pacific files. Combine large and small hydro. Preserve geothermal, biogas and biomass. |
| NYISO | [Real-time fuel mix](https://oasis.nyiso.com/RT_FUEL_MIX) | Offset-aware Eastern hour endings. Preserve dual fuel and other renewables without estimating a solar share. |
| PJM | [Data Miner generation by fuel](https://dataminer2.pjm.com/feed/gen_by_fuel/definition) | Account-only hourly report. Inspect publication lag locally. Keep data and derivatives private. |
| ISO-NE | [Generation fuel mix](https://webservices.iso-ne.com/docs/v1.1/rest.genfuelmix.day.day.html) | Account-only inspection of reported timestamps and categories. Keep [dispatch estimates](https://www.iso-ne.com/isoexpress/web/reports/operations/-/tree/gen-fuel-mix) out of observed production scores. |

## Interval hosting

The model page has a **5 min readings** option under Delivery for ERCOT and California. The viewer serves at most the past day of completed samples at `api/readings/ercot` and `api/readings/caiso`. These on-demand routes use fixed source URLs, retain successful responses in memory for four minutes per process and allow a minute of downstream caching. A delayed or invalid source can return 503. Neither route starts inference. Hourly forecasts stay hourly.

To run a separate California forecast trial, set `GRID_CAISO_INTERVALS=1` on the regional research worker. Allow this writer to read and write `caiso-5m-v1/*` and `public/caiso-5m.json` in the research archive. Grant the viewer read access only to the additional snapshot. The worker reuses regional weather and skips the trial on a failed interval download. The trial uses dated [California ISO, Today’s Outlook](https://www.caiso.com/todays-outlook/supply) supply files without an operator forecast comparator. Preserve source credit and check [California ISO terms](https://www.caiso.com/privacy-terms-of-use) for your use. The existing hourly California experiment is independent.

MISO, SPP and NYISO interval experiments remain local pending source review. There are no public interval routes for these operators or for PJM and ISO-NE.

## Running a local comparison

Use the [CPU environment](README.md). Repeat a few minutes after your chosen minute of every hour. Keep the same local archive. Do not run concurrent writers.

```sh
python -m research.local --region miso --intervals --competitors
python -m research.export .cache/research/miso-5m-v1/comparisons > .cache/miso-5m.csv
```

The local snapshot lives under `.cache/research/public/miso-5m.json`. The command also writes a local preview under `.cache/research-miso-5m.json`. Only the California trial has a corresponding viewer route. Substitute `spp`, `caiso` or `nyiso` for `miso`. For Texas use `python -m research.local --competitors`. Exports become available after later runs observe completed hours.

For the four new trials, we interpret MISO, SPP and California labels as interval starts and NYISO labels as ends. Check these assumptions, source coverage, meter semantics and redistribution rights before any public rollout. Five-minute sampling describes source granularity. Polling and publication delays can be longer. Input checks reject reports over 30 minutes old. The cache retains first-seen complete rows for up to 48 hours. Models use up to 288 prior samples with a minimum history of 18 slots and 95% coverage. Positive generation excludes imports, charging and discharging. Weather aggregates observations through the last full hour and uses the NWS forecast for the current and upcoming hours. Only twelve complete, aligned observations from the same operator feed can become a scored hourly mean. No EIA fallback or synthetic five-minute values enter these outcomes.

## Local account checks

With authorized credentials already configured in your process environment, use `python -m research.account_mix pjm` or `python -m research.account_mix isone`. The respective variables are `PJM_API_KEY` or `ISONE_API_USERNAME` and `ISONE_API_PASSWORD`. The commands report interval counts, start times and observed gaps, discard readings and have no public route. Tests use synthetic fixtures. Live authenticated generation reports still need verification. See the [operator access notes](../DIRECT.md).
