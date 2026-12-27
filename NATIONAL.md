# National grid and individual markets

[Run from source](README.md#run-from-source) and open the [national overview](http://127.0.0.1:4178/?region=national). The initial geography build takes time and uses public downloads. State extracts are reused across markets. Resume interrupted preparation with the same command. Keep all generated data in the ignored local cache.

## Compare markets

1. Use **Only** beside PJM to isolate its plants and hourly demand. Check ERCOT to add a second market. The [comparison URL](http://127.0.0.1:4178/?region=national&isos=texas,pjm) records the selection. On narrow screens open **Markets** first.
2. Move the slider to compare the same hour across markets. A missing report leaves the combined value blank. The separate Lower 48 total stays independent of the selected markets.
3. Select the arrow beside a market or a market label on the map to explore its regional layers. Choose **National** in the header to return. Region changes reload the page and clear local imports.
4. **National** in the market list restores all market and other plants, the high-voltage layer and the map extent. **Latest** returns the slider to the most recent report.

## Data and limits

- The [EIA Hourly Electric Grid Monitor](https://www.eia.gov/electricity/930-content/about.html) supplies UTC hour-ending observations. Average MW equals MWh divided by the one-hour interval. The national series uses US48 directly. The seven regional series use [balancing authority codes](markets.json). SPP requires both SWPP and SWPW for each hour. National demand includes loads outside these seven markets. The view excludes Alaska, Hawaii and U.S. territories.
- Plant colors follow the [EIA-860M](https://www.eia.gov/electricity/data/eia860m/) balancing authority field. The overview groups operating units by plant ID once. Gray indicates another or unassigned authority. ERCOT’s detailed Texas map retains statewide plant coverage. New western SPP membership may lag the inventory.
- [OpenStreetMap](https://www.openstreetmap.org/copyright) transmission ways are deduplicated by object ID, simplified for the overview and shown at 230 kV and above. The transmission switch is independent of market selection. Geographic proximity cannot establish operator responsibility, electrical connectivity, flow or outages. The overview uses schematic market labels. Individual maps add the full mapped voltage range, substations and greater geographic detail across whole states.
- PJM, CAISO, NYISO and ISO-NE use hourly EIA demand, net generation, interchange, wind, solar and available day-ahead demand forecasts. Regional timestamps follow Eastern or Pacific time. Generation can lag demand by a day. Replay only pairs exact hours. NWS point weather and the experimental storm indicator run independently. See [direct market reports](DIRECT.md) for pricing locations, reserve products and local account requirements. Direct renewable forecasts remain out of scope for these four markets. [PJM website rules](https://www.pjm.com/markets-and-operations/etools/pjm-website) prohibit scraping Data Miner feeds from its website. Review redistribution rights before adding any direct operator feed.
- ERCOT, MISO and SPP retain their operator-specific dashboards. Readings may differ from the national comparison because of source, cadence and reporting boundaries. Demo meters are synthetic and independent of the market timeline.

## Hosting and contributions

Set `EIA_API_KEY` in the server environment for routine use. The [public demo key](https://api.data.gov/docs/rate-limits/) is for local evaluation. A server process caches balance and fuel reports separately for 15 minutes. Configure a dedicated key and coordinate refreshes across instances before enabling production traffic. Never commit keys, downloaded data or customer files.

Useful contributions include validating balancing authority changes, checking authenticated adapters against authorized reports, testing the map on lower-memory devices and replacing schematic labels with licensed footprint boundaries. Add fabricated fixtures for missing intervals, repeated hours, negative values and forecast rollover.
