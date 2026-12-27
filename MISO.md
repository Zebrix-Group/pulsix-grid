# Midcontinent (MISO) preview

Choose **MISO** in the region selector or open [the local map](http://127.0.0.1:4178/?region=miso). Texas is the default. Changing region reloads the page and clears local imports, replay, selections and overlays. Save any files you want to reuse.

## Build

Follow [the source setup](README.md#run-from-source) and prepare both geographies before building the viewer.

```sh
uv run --locked --group build python prepare.py
uv run --locked --group build python prepare.py --region miso
npm run build
uv run --locked --no-dev python server.py
```

The MISO builder makes one sequential Overpass request per state, reuses existing downloads and rejects incomplete responses. Rerun the same command after an interruption. Use regional extracts for repeated or scheduled builds. Keep generated data in the ignored `.cache` directory. The hosted package requires all seven regions and the national overview and includes their manifests, compressed OSM extracts and separate MISO road files fetched on zoom.

## What the map covers

- The [U.S. MISO footprint](https://www.ferc.gov/participation-midcontinent-independent-system-operator-miso-processes) includes portions of 15 states. Census counties, roads and places and [OpenStreetMap](https://www.openstreetmap.org/copyright) lines and substations show **whole-state context**, including other grids. The state outlines do not trace utility territories. The map excludes Manitoba. It cannot establish who serves a site or how much power a line carries.
- Each OSM way or substation appears once by object type and ID across state extracts. A way is a mapped segment. The displayed OSM date is the oldest state extract. The highest numeric voltage controls the color and filter.
- The [EIA-860M](https://www.eia.gov/electricity/data/eia860m/) inventory sums operating generator nameplate capacity by plant ID for balancing authority code **MISO**. A plant outside that list may be physically near a mapped line. The Texas view retains its statewide plant selection.
- Select **Explore demo twins** to load three fictional buildings with five meter channels. The demo and local meter CSV workflow use Central time independently of the market. Real Texas meter connections stay out of the MISO viewer. Imported scenes and layer files stay in the browser.

## Market data and replay

The [MISO public displays](https://public-api.misoenergy.org/) use [fixed EST](https://cdn.misoenergy.org/MUI%202.0%20API%20User%20Guide629008.pdf) (UTC−5). The adapter converts timestamps to Unix milliseconds before joining intervals. The price table uses eight published hubs. Markers are approximate city anchors, and hub prices are wholesale benchmarks.

| Display | Inputs and conventions |
| --- | --- |
| Demand | Five-minute total load from RealTimeTotalLoad. Cleared volumes and forecast values are excluded. |
| Wind, solar and storage | FuelMix/Today observations. Negative battery MW indicates charging. |
| Estimated reserve margin | System rows of CsatRealTimeReserveMargin through the current interval. This metric differs from ERCOT physical responsive capability. |
| Real-time and day-ahead | Five-minute ex-post hub LMP from the rolling and consolidated displays. Hourly day-ahead ex-post LMP comes from the [daily market report](https://www.misoenergy.org/markets-and-operations/market-reports/) and consolidated display. At 13:05 EST the matching hour ends at 14:00. |
| Price spread | Live real-time minus matching day-ahead LMP in USD/MWh. Missing pairs are omitted. |

Replay freezes available observations for up to 24 hours. A cold start is limited to the history each provider supplies, particularly for reserve margin. Reserve estimates have a 15-minute lookback. Other readings require an exact timestamp. The viewer flags delayed feeds, preserves zero and shows a dash for missing readings.

## Forecast and weather

The next 24 hours combine system CSAT load forecasts with WindSolar/GetCombined hour-ending forecasts. The display reports **retrieval times** because the forecast rows lack issue times. Net load subtracts wind and solar forecasts from load. The steepest positive change uses consecutive complete hours. Coverage can shorten during feed rollover. NWS forecasts supply weather context and a [storm exposure indicator](FORECAST.md), independent of the market forecasts. The indicator is experimental and does not predict outage probability.

[Regional configuration](miso.json) lists 32 airport observation sites, 15 USCRN irradiance sites and 16 fixed NWS forecast locations. Availability varies. NWS alert areas span the same 15 states. [Weather limits](WEATHER.md) apply.

## Hosting

Market and weather endpoints use a fixed list of public sources. No credentials or viewer coordinates are sent. The in-process MISO cache shares responses between requests and limits each display to at most one request per 90 seconds. Before scaling across instances, coordinate refreshes centrally to honor [MISO’s usage guidance](https://www.misoenergy.org/markets-and-operations/rtdataapis/). Review provider terms before redistribution. The project MIT license applies to the code. OSM data remains under ODbL.
