# National grid and individual markets

[Run from source](README.md#run-from-source) and open the [national overview](http://127.0.0.1:4178/?region=national). The initial geography build takes time and uses public downloads. State extracts are reused across markets. Resume interrupted preparation with the same command. Keep all generated data in the ignored local cache.

## Compare markets

1. Use **Only** beside PJM to isolate its plants and hourly demand. Check ERCOT to add a second market. The [comparison URL](http://127.0.0.1:4178/?region=national&isos=texas,pjm) records the selection. On narrow screens open **Layers** first.
2. Move the slider to compare the same hour across markets. A missing report leaves the combined value blank. The separate Lower 48 total stays independent of the selected markets.
3. Select the arrow beside a market or a market label on the map to explore its regional layers. Choose **National** in the header to return. Region changes reload the page and clear local imports.
4. **National** in the market list restores all market and other plants, the high-voltage layer and the map extent. **Latest** returns the slider to the most recent report.

The map opens on a [globe](README.md#see-the-grid-in-3d). Press **3D** to switch to the [flat map](http://127.0.0.1:4178/?region=national&view=flat) and back. The market, radar, weather and utility controls work on both. Pages embedded with `embed=1` open flat unless the link has `view=3d`.

## Estimated plant output

Press **Estimated output** on the globe or open it [directly](http://127.0.0.1:4178/?region=national&view=3d&output=1). Columns take the color of each plant's main fuel. Their height is an estimated average MW for the hour and their width still shows size. EIA publishes generation by fuel about a day after demand, so the timeline moves to the latest full day of reports. Demand, sunlight and output then share the same hour.

No public source reports each plant every hour. The estimate shares what is reported:

1. Read hourly generation by fuel for about 60 balancing authorities from [EIA-930](https://www.eia.gov/electricity/930-content/about.html). This covers the seven markets and most of the Southeast and West.
2. Add up nameplate MW by fuel for the plants in each authority, using [EIA-860M](https://www.eia.gov/electricity/data/eia860m/) units in service or on standby. `plant_fuels.py` builds this from the [PUDL](https://docs.catalyst.coop/pudl/) copy, which can be a month older than the map's inventory.
3. Give each plant its share by size, never above nameplate. Every gas plant in an authority therefore runs at the same percentage. Real plants differ widely, and one may be off while its neighbor is full.

- A plant with no report for its fuel has no column. It is never drawn at zero. EIA-930 does not cover Alaska or Hawaii, so none of their plants have an estimate. On December 28, 2026 the estimate covered 96% of mapped MW in the Lower 48. Most of the rest is in the new western SPP area, whose plants still carry older authority codes.
- Storage sits flat while its authority's storage is charging as a whole. Solar and wind reported with their batteries count as solar and wind.
- Where an authority has no pumped storage report, those plants share its hydro report.
- A category that reports over 1.2 times its plants' nameplate covers something else and is left out. In California, "other" includes batteries.
- `GET /api/output` returns `hours` and MW by authority and fuel, with `null` for a missing report. The day ends at the last hour that 80% of authorities have reported. Areas outside the seven markets are cached for 15 minutes and take two or three EIA requests, so set `EIA_API_KEY` for regular use.

## Radar and weather

Select **Radar** to switch the timeline from hourly demand to five-minute radar scans. Choose **All plants** for geographic context or **Solar exposure** to explore sites near strong returns and possible arrivals through 30 minutes after the latest scan. See [weather sources, playback and limitations](WEATHER.md). The national **Weather** controls can also show station measurements and NWS alerts with either timeline.

## Carbon intensity

Open the [comparison directly](http://127.0.0.1:4178/?region=national&carbon=latest). Selecting a market in this comparison opens its regional map with the same carbon hour selected, if available.

Expand **Carbon intensity** in the national Markets panel to compare all seven markets at one UTC hour, or in the regional price or reports panel to inspect one area in local time. On a regional map close the selected asset first. Use the carbon slider to browse up to 48 observations. **Latest** restores the newest estimate. Fuel mixes often arrive a day after demand, so this history is independent of the map replay. The national panel uses the latest common hour within three hours of the latest Lower 48 observation. Otherwise it displays the latest Lower 48 hour with blanks for missing markets.

This is a Pulsix estimate of **direct fossil CO₂ per kWh generated**. We use the [EIA-930 hourly generation mix](https://www.eia.gov/electricity/930-content/about.html) and [EIA's 2023 national utility-scale averages](https://www.eia.gov/tools/faqs/faq.php?id=74&t=11). Coal, gas and petroleum use 2.31, 0.96 and 2.46 lb CO₂/kWh respectively. Multiply by 453.59237 to convert to grams per kWh, numerically equal to kg per MWh. Multiply each factor by the corresponding MWh, sum the kg and divide by total included MWh. SPP combines both authorities before division. Lower 48 uses US48 independently.

- Include positive reported output by fuel, omit standalone storage and ignore negative readings such as plant auxiliary loads. No emissions are assigned to wind, solar, hydro or nuclear. Integrated wind and solar storage follow their reported source.
- **Unmodeled** is the share of generation without an assigned factor, including geothermal, other and unknown sources. It remains in the denominator and can bias the estimate low. Amber highlights shares of 10% or more. Actual fuels and plant efficiency vary. This metric excludes imported electricity, lifecycle emissions and upstream methane. It cannot establish marginal emissions, emissions avoided or a building's carbon footprint.
- Require the regular fuel streams for each balancing authority. Include intermittent petroleum and coal reports where available. Missing required fuels, mismatched SPP hours and empty generation leave gaps. Estimates past 36 hours are highlighted and those at least 96 hours old are omitted.
- `GET /api/carbon` returns `areas` keyed by the market IDs and `national`, with UTC hour ends in milliseconds, intensity in g CO₂/kWh, positive generation, modeled fossil generation, unmodeled MWh and estimated kg CO₂. Check `error` for a failed refresh and `checked` for the last successful fetch. The 15-minute cache is shared with wind and solar. No operator credentials are used.

## Data and limits

- The [EIA Hourly Electric Grid Monitor](https://www.eia.gov/electricity/930-content/about.html) supplies UTC hour-ending observations. Average MW equals MWh divided by the one-hour interval. The national series uses US48 directly. The seven regional series use [balancing authority codes](markets.json). SPP requires both SWPP and SWPW for each hour. National demand includes loads outside these seven markets. Hourly demand and fuel mix exclude Alaska and Hawaii. The map shows their plants, which belong to no market here, along with their lines, weather and radar. U.S. territories are left out.
- Plant colors follow the [EIA-860M](https://www.eia.gov/electricity/data/eia860m/) balancing authority field. The overview groups operating units by plant ID once. Gray indicates another or unassigned authority. ERCOT’s detailed Texas map retains statewide plant coverage. New western SPP membership may lag the inventory.
- [OpenStreetMap](https://www.openstreetmap.org/copyright) transmission ways are deduplicated by object ID, simplified for the overview and shown at 230 kV and above. Alaska and Hawaii are shown at 50 kV and above, because most of their bulk lines run at 57 to 138 kV. The transmission switch is independent of market selection. Geographic proximity cannot establish operator responsibility, electrical connectivity, flow or outages. The overview uses schematic market labels. Individual maps add the full mapped voltage range, substations and greater geographic detail across whole states.
- PJM, CAISO, NYISO and ISO-NE use hourly EIA demand, net generation, interchange, wind, solar and available day-ahead demand forecasts. Regional timestamps follow Eastern or Pacific time. Generation can lag demand by a day. Replay only pairs exact hours. NWS point weather and the experimental storm indicator run independently. See [direct market reports](DIRECT.md) for pricing locations, reserve products and local account requirements. Direct renewable forecasts remain out of scope for these four markets. [PJM website rules](https://www.pjm.com/markets-and-operations/etools/pjm-website) prohibit scraping Data Miner feeds from its website. Review redistribution rights before adding any direct operator feed.
- ERCOT, MISO and SPP retain their operator-specific dashboards. Readings may differ from the national comparison because of source, cadence and reporting boundaries. Demo meters are synthetic and independent of the market timeline.

## Hosting and contributions

Set `EIA_API_KEY` in the server environment for routine use. The [public demo key](https://api.data.gov/docs/rate-limits/) is for local evaluation. A server process caches balance and fuel reports separately for 15 minutes. After a failed request it tries again in 1 minute, then backs off to 15. Configure a dedicated key and coordinate refreshes across instances before enabling production traffic. Never commit keys, downloaded data or customer files.

Useful contributions include validating balancing authority changes, checking authenticated adapters against authorized reports, testing the map on lower-memory devices and replacing schematic labels with licensed footprint boundaries. Add fabricated fixtures for missing intervals, repeated hours, negative values and forecast rollover.
