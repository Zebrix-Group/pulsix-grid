<img src="web/pulsix-grid.svg" alt="" width="72" align="left" />

# Pulsix Grid

**An open-source grid explorer from Pulsix AI.**

[Explore the national map](https://pulsixgrid.ai/) · [Explore Texas](https://pulsixgrid.ai/?region=texas) · [Explore MISO](https://pulsixgrid.ai/?region=miso) · [Explore SPP](https://pulsixgrid.ai/?region=spp) · [Try synthetic building twins](https://pulsixgrid.ai/?region=texas&demo=1) · [Join Discord](https://discord.gg/Z3UUyvvk7K) · [Contribute](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [MIT](LICENSE)

[Explore US utility service areas](https://pulsixgrid.ai/?region=national&utilities=1&areas=us) · [Find a coverage gap](UTILITIES.md#find-a-coverage-gap) · [Explore utility companies](https://pulsixgrid.ai/?region=national&utilities=1) · [Utility service areas, rate schedules, incentives and ownership sources](UTILITIES.md) · [Utility public data integration spec](UTILITY_DATA.md)

Trace a transmission line, look up a plant, inspect regional ERCOT prices or compare a building's demand across meter channels. Texas is our first region. [MISO](MISO.md) adds 15-state context. [Southwest Power Pool](SPP.md) adds a 17-state map. The [national preview](NATIONAL.md) compares seven markets and adds PJM, CAISO, NYISO and ISO-NE detail views. The [direct market reports preview](DIRECT.md) adds pricing locations and reserve products where available. Our goal is a reusable map that brings public infrastructure, regional observations and building models together.

## Our mission

> To build an open, collaborative digital twin of the electrical grid and the built environment, empowering anyone to understand, simulate and improve how the world generates, distributes and consumes energy.

**Phase 2 is underway.** Help build the developer platform for local interval imports, a shared building format and plug-in data layers. [Read the seven-phase roadmap](ROADMAP.md) or [pick a Phase 2 task](https://github.com/Zebrix-Group/pulsix-grid/milestone/1).

## Help build the next release

Try a [starter issue](https://github.com/Zebrix-Group/pulsix-grid/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22). We especially welcome help with accessible charts, regional data adapters, building imports and data quality. No cloud credentials are needed. To propose a feature, describe a question someone should be able to answer with the map.

Join the [Pulsix AI Discord](https://discord.gg/Z3UUyvvk7K) for community help. To request the **Grid Contributor** role, post in **#help** with a link to your public issue or pull request. The role opens **#grid-development**, **#grid-data** and **#grid-reviews**. GitHub issues and pull requests stay open to everyone.

## Privacy

The local viewer is read-only. The regional maps need no accounts, cloud infrastructure or customer files. EIA reports use a rate-limited public demo key by default. For regular use set `EIA_API_KEY` on the server. Optional campus scenes stay in browser memory. This prototype is for exploration, not operations, dispatch, billing, emergency decisions or interconnection studies.

Compare [estimated carbon intensity](NATIONAL.md#carbon-intensity) across all seven markets and the Lower 48. Open the Carbon intensity panel to explore hourly generation estimates and the share of output without an emissions factor.

## Run from source

The detailed map and globe use WebGL 2. If browser graphics fail, the national page draws a simpler 3D globe on a 2D canvas, and regional pages switch to a basic flat map. Both use the same public grid files. Use **Full 3D** or **Enable 3D** for graphics settings and retry. Try `?region=texas&basic=1` or `?region=national&basic=1` to open it directly. Drag or use arrow keys to pan, use + and - to zoom, and press Home to fit. Terrain, radar, utility overlays and address tracing need the full viewer.

Use Python 3.13 with uv and Node 24. From this directory run the following commands in order.

```sh
npm ci
uv run --locked --group build python prepare.py
uv run --locked --group build python prepare.py --region miso
uv run --locked --group build python prepare.py --region spp
uv run --locked --group build python prepare.py --region pjm
uv run --locked --group build python prepare.py --region caiso
uv run --locked --group build python prepare.py --region nyiso
uv run --locked --group build python prepare.py --region isone
uv run --locked --group build python prepare.py --region alaska
uv run --locked --group build python prepare.py --region hawaii
uv run --locked --group build python prepare.py --region national
uv run --locked --group build python utilities.py
uv run --locked --group build python plant_fuels.py
npm run build
uv run --locked --no-dev python server.py
```

Open [Pulsix Grid](http://127.0.0.1:4178/) or the [national overview](http://127.0.0.1:4178/?region=national). For a smaller local build, run only the preparation command for the desired map. Stop the foreground server with Ctrl+C. To change ports, add `--port 4180` to the server command. The source package includes neither the generated map nor private site data. Network access is needed for the initial downloads and current observations. The public server listens only on loopback and allows only known routes. Keep it local.

Once built, launch with just `python server.py` using Python 3.13. On Windows use `uv run --locked --no-dev python server.py` to include the time zone database. The interface follows [Pulsix AI](https://pulsixai.io/) dark and light tokens with locally bundled Inter and JetBrains Mono. The shade and line geometry remain dark in both modes.

## Explore

- [Trace upstream candidates](RELATIONSHIPS.md#trace-upstream-candidates) from a US address, a map pin or a twin. Inspect possible substation and plant matches, mapped line paths, storm overlap and regional generation.

- Open **Relationships** on a utility, power plant, substation, transmission line or building twin. Follow a row to inspect the other end on the map. Try [Austin Energy on the local Texas map](http://127.0.0.1:4178/?region=texas&utilities=1015-TX&relationships=1). [Relationship sources and optional Neo4j setup](RELATIONSHIPS.md) explain the difference between reports, geographic overlap and proximity.

Choose **National** to compare markets or select one of seven individual markets in the header. ERCOT remains the default. Switching regions reloads the viewer. See the [MISO](MISO.md) and [SPP](SPP.md) guides for hub prices, market clocks, forecasts, building examples and geographic limits. The following market-specific instructions describe Texas.

- Pan or zoom, click an asset, or search a place, plant, named substation or line. Plant IDs and OSM references such as `way/123` also work. The view includes Texas outside the ERCOT market. A line crossing the border may continue into a neighboring state.
- Use Layers to toggle geometry, filter plants by technology, and set a minimum voltage. Green marks the highest voltage band. Pale dots are mapped substations. Gold dots are plant sites. A hybrid plant is included in each applicable technology filter and its displayed MW is the total site nameplate.
- Select a zone in the prices panel. RT is the provisional quarter-hour settlement point price in USD/MWh and DA is the corresponding hourly day-ahead value. Labels on the map are approximate regional callouts. A city, ZIP, parcel, neighboring line or substation does **not** establish a settlement assignment or electrical connection. Use verified service records for that purpose. Zoom in to see more labels.
- Live follows the latest available observation per feed. The clock beside ERCOT shows the reserves publication time. Open Sources for all publication times. Delayed feeds keep their last readings with a warning. The button reads Latest if any feed is delayed. During a new fetch the viewer can initially show cached data.
- Play or drag the timeline to freeze the currently available day and inspect interval ends. Metrics use matching observations, with up to 60 seconds of lookback for PRC. System readings are snapshots, not quarter-hour averages. Missing observations show a dash. Return to Live for current data. Battery charging is negative. A price is not a retail bill.
- The public dashboard endpoints can change. The shared cache checks reserves at most every 30 seconds and the other sources at most every 90 seconds as viewers poll. It keeps only the latest successful response for each feed in `.cache`. The server rejects a regressing publication time. Warnings begin on request errors or after 3 minutes for reserves, 12 for five-minute products and 25 for prices. This is a prototype policy, not an ERCOT service guarantee.

## See the grid in 3D

The national page opens on a [globe](http://127.0.0.1:4178/?region=national). Press **3D** for the [flat map](http://127.0.0.1:4178/?region=national&view=flat), which skips the 3D download. Every mapped plant in the 50 states stands on it, colored by market, with lines of 230 kV and above in the Lower 48 and 50 kV and above in Alaska and Hawaii. Press **Alaska** or **Hawaii** to visit them, then open either one up close. Their plants are smaller, so their columns are drawn 8 times taller, and the panel says so. On **Latest** the sun keeps real time, so night creeps across the globe. Demand keeps its own label because reports arrive an hour or more later. Choose an earlier hour and the sun moves to it. Choose a market to fly into its own 3D view. The stars and shooting stars behind it are decoration, and they hold still if your device asks for reduced motion.

- **Estimated output:** press it to see columns rise and fall by fuel, then press play to run the day. It is [an estimate](NATIONAL.md#estimated-plant-output), not a reading of any plant.
- **Radar:** scans rise off the globe and off each market. Height shows echo strength, not storm altitude.
- **Utilities:** open **Utilities** for a column per company. Choose what height shows: electricity, customers, home price, time without power or customer solar. Each stands at the middle of its reporting counties, or of its service area when **Map coverage** shows one. That is not an office or a plant. Select one to raise its area and turn its associated plants gold.

All seven markets have a 3D view, such as [Texas](http://127.0.0.1:4178/?view=3d) or [California](http://127.0.0.1:4178/?region=caiso&view=3d). The land rises with real terrain under a sun that keeps real time, or follows the interval you replay. Column height is a plant's nameplate MW. Where a market publishes prices for the map's zones, beams show them, blue when negative and absent when missing. Zoom in for structures, wires, plants and substations.

Up close, the ground is real satellite imagery. Towers, wind turbines, solar rows, substation yards and the buildings of large power plants stand where they are mapped. Shadows follow the sun, trackers turn with it and turbine beacons flash after dark.

[Alaska](http://127.0.0.1:4178/?region=alaska&view=3d) and [Hawaii](http://127.0.0.1:4178/?region=hawaii&view=3d) have the same maps, 3D view, radar and weather. Neither has a wholesale market or hourly EIA reports, so their panels show installed capacity and say that demand, fuel mix, prices and forecasts are unavailable.

What is real and what is typical:

- **Mapped:** positions, yard outlines and building footprints. Tower shape, turbine size and building height also come from the map where someone recorded them.
- **Typical:** untagged shapes and heights, wires, yard equipment, stacks and reactor domes. Where nothing is mapped, a plant gets an illustrative layout.
- **Imagery:** 2021 composite. It is 10 m around the largest plants. Elsewhere it is about 130 m, or 260 m in MISO, SPP and PJM and 500 m on the globe, so newer sites can look empty.
- **Not shown:** line flow and measured output of individual plants. In the market views, wind and solar brightness follows market-wide output. Terrain is raised 3× in the market views. The globe is smooth.

Existing checkouts need the terrain and scenery once. Add `--region pjm` to the first command, and `pjm` to the second, for any other market or state. The second command reads public buckets, needs no account and takes several minutes per market. Without a name it builds all nine and the globe. Anything not prepared falls back to plain ground and typical models.

```bash
uv run --locked --group build python prepare.py --elevation
```

```bash
uv run --locked --group scene python scenery.py texas
```

```bash
npm run build
```

Terrain comes from [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), mapped equipment from [Overture Maps](https://overturemaps.org/) and OpenStreetMap, and imagery from [ESA WorldCover](https://esa-worldcover.org/) with modified Copernicus Sentinel data 2021. The rest of the globe is [Natural Earth](https://www.naturalearthdata.com/). The viewer loads each pack whole once you turn 3D on, so no request reveals where you look. That is about 7 MB for the globe and 7 to 25 MB for a market.

## Forecast the next 24 hours

Open **Layers → Grid forecast** in Live mode for hourly ERCOT demand, wind and solar forecasts. Jump to the peak or steepest rise in net load. Select a city to see forecast weather, nearby mapped substations and an experimental storm exposure indicator. See [sources and assumptions](FORECAST.md).

## Explore weather

Open [AI Forecast](https://pulsixgrid.ai/?region=texas&ai=1) in any of the seven markets, or select a market from the [national map](https://pulsixgrid.ai/?region=national). Compare Google TimesFM 2.5, Amazon Chronos-Bolt Small, Chronos-2 with and without weather, the last reading and available operator forecasts. Separate leaderboards score each series against subsequent actuals. The six markets outside ERCOT use delayed U.S. EIA-930 data. [Run the experiment locally and export results](research/README.md). See [five-minute trials and account checks](research/INTERVALS.md).

Select **Explore forecasts vs actuals** in AI Forecast or **Explore model history** on the national map. Add `?models=1&region=national` to the viewer URL for the complete seven-market sum. Drill down by market, fuel, forecast horizon and model. Inspect the selected hour in UTC, download the visible series and compare signed errors as actuals arrive. The [model history guide](research/README.md#forecast-history) explains missing points and five-minute readings.

See the [offline Chronos-2 benchmark](benchmarks/README.md) and [Texas pilot results](benchmarks/RESULTS.md) for historical weather, solar generation and price forecasts.

Try the [experimental storm impact outlook](IMPACT.md) under **National → Radar → Solar exposure → Grid impact**. Change the assumed reduction in solar output, inspect five-minute replacement ramps and compare a price stress scenario with public prices in ERCOT, MISO and SPP.

Open **National → Radar** for a [local Lower 48 radar loop](http://127.0.0.1:4178/?region=national&radar=1). Press Play to replay up to an hour of 1 km NOAA radar scans. Choose Latest to see which solar sites may be in the next 30 minutes of a storm's path. Select a site to zoom in. These are experimental exposure estimates. Actual production and outages are unknown. Rebuild the national file with `uv run --locked --group build python prepare.py --region national` when upgrading an older checkout.

Open **Layers → Weather** to color reporting stations by temperature, wind speed or solar irradiance. Select a station for its reading and time, or replay a past market interval. Storm alerts show live NWS areas when available. See [weather sources and limits](WEATHER.md) for coverage, publication delays and replay rules.

## Add a community data layer

Open **Layers → Community layers** and switch on **Wind speed demo**. Try **Route demo** and **Study area demo** for lines and polygons. Enable **ERCOT price spread** for a live regional comparison of real-time and day-ahead prices. Choose **Download layer template** to adapt the example and **Add layer JSON** to load your own features locally. See the [layer SDK and contributor tutorial](LAYERS.md).

## Preview a meter CSV locally

In your local build, open **Layers → Preview meter CSV → Try example**. Inspect missing quarter-hours, estimates and duplicate readings across two synthetic days. Use **Choose CSV** for one channel of your own. Closing clears the report. See the [file format and adapter SDK](INTERVALS.md) for a sample and testing guide.

## Add a private digital twin

Drop one or more **scene.json** files onto the map, or use **Import twins**. In an existing campus workspace look in the scene directory beside the USD layers. The files are read in the browser. The viewer does not publish them or record site coordinates in URLs. Reload clears the session. Reimporting a matching key replaces that site. Keep the originals outside this source tree.

For new exports use the [Pulsix Grid Twin Standard v1 draft](standard/README.md). Try **Layers → Download v1 example** for a synthetic office or check a scene locally with `node standard/check.mjs scene.json`. Existing unversioned scenes still open. The short example below uses v1. Origin is WGS84. Ring vertices are metres east and north of origin, height in metres. Parcels and trees are optional. Each tree stores east, north and radius. A lane contains modeled kW by simulation hour.

```json
{
  "twinVersion": 1,
  "site": {
    "key": "example",
    "name": "Synthetic building",
    "origin": { "longitude": -97.74, "latitude": 30.27 },
    "footprints": [
      {
        "height": 12,
        "ring": [
          [0, 0],
          [55, 0],
          [55, 45],
          [0, 45]
        ]
      }
    ],
    "parcels": [
      [
        [-20, -20],
        [80, -20],
        [80, 70],
        [-20, 70]
      ]
    ],
    "trees": [[-5, 10, 3]]
  },
  "replay": { "lanes": { "fixed": { "kw": [50, 46, 42, 65] } } }
}
```

**Building** frames the extruded footprint. **Nearby grid** widens the view. Use the scenario selector and hour slider to inspect precomputed EnergyPlus loads independently of market time. Grid does not execute an IDF, infer a measured load or automatically align a simulation year with the current date.

**OpenUSD context** downloads `grid-context.usda`. Save it beside the matching `twin-<lane>.usda` or `site.usda` for a scene with no lanes. Open the new layer in a USD viewer or Omniverse with its original sibling files present. It sublayers the campus and adds a Z-up metre-scale /GridContext sibling in the same local frame. The export includes nearby substation points and runs of line vertices within 5 km. Segments straddling the clipping radius can be truncated or omitted. The lines sit on a reference plane. They do not depict sag, conductor height, flow or feeder membership. Treat any exported stage as private. The browser preview uses footprints, not a full USD renderer.

## Data and maintenance

- [OpenStreetMap](https://www.openstreetmap.org/copyright) via [Overpass](https://overpass-api.de/). © OpenStreetMap contributors, Open Database License 1.0. One state query retrieves mapped power=line ways and substation centers. Some overhead lines are lower voltage or missing tags. A way is a segment, not a unique circuit. Centers of polygons and relations are approximations. Coverage varies. This uses public OSM directly, with no customer records.
- [EIA-860M](https://www.eia.gov/electricity/data/eia860m/) November 2026 Operating sheet. Generator MW summed by plant ID for Texas inventory, including standby units. The fixed workbook may move to the EIA archive. Update the source path if needed. The sheet is a dated inventory, not live plant output.
- [Census cartographic boundaries](https://www.census.gov/geographies/mapping-files/2024/geo/carto-boundary-file.html) 2024 counties and places, with [TIGER](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html) 2025 primary and secondary roads on zoom. [Natural Earth](https://www.naturalearthdata.com/downloads/50m-raster-data/50m-shaded-relief/) provides the land and shaded relief. The 3D button tilts the map outside Texas. Relief is cartographic shading.
- [ERCOT](https://www.ercot.com/gridmktinfo/dashboards) public demand, PRC, fuel mix, storage and prices. See [ERCOT terms](https://www.ercot.com/help/terms). The app does not use participant credentials or submit actions.

The builder downloads missing files into `.cache/`, then writes a compressed GeoJSON bundle. Rebuild after changing the source list. `prepare.py --refresh` redownloads all source files. Run `npm run build` after preparing data to reproject the shaded relief. Avoid frequent statewide queries. For large deployments switch from public Overpass to regional extracts. If a public service is unavailable, keep the previous generated bundle until refresh succeeds.

## Architecture and release boundary

- `markets.json` associates balancing authorities with markets. Individual region files define bounds, state identifiers, nearby city labels, market anchors and time zone. `prepare.py` builds seven markets, two states and the national overview. `eia.py` serves shared hourly reports. `miso.py` and `spp.py` adapt public market reports with shared history in `market_data.py`. `server.py` contains the ERCOT adapter and allowlisted local server. `web/model.ts` handles market alignment, site projection and USD. `web/map.ts` renders GeoJSON with MapLibre GL. `web/scene/` adds the 3D view of a market with three.js and `web/globe/` the national globe. `scenes.json` sets the terrain frame and imagery detail of each. `web/app.tsx` hosts the controls and the local import boundary.
- For national coverage, partition the geometry by region into versioned vector tiles. Keep market adapters separate from state boundaries, since a state can span multiple balancing authorities. Preserve IDs, source dates, units, publication times, DST-aware interval ends and revisions. The two market views use different time steps, labels and data sources. This build is not a national data service.
- The hosted build uses a separate read-only handler with public infrastructure layers, operator and EIA observations and opt-in synthetic twins. It has no private meter route. To build that package, run `npm run build:hosted` after preparing all ten maps, then `python package_hosted.py`. This produces an ignored `.cache/public.zip` for a Lambda HTTP API mounted at /grid/map on Pulsix Energy and at / on pulsixgrid.ai. The root mapping also serves the /grid/map/ asset and API paths. Address search requires an exact match between the configured origin and the gateway domain. Run the regular build again before starting the local viewer.

## License and credits

Copyright © 2026 Pulsix AI (Zebrix Group Inc.). The software is available under the [MIT License](LICENSE). Retain the copyright and permission notice when distributing copies or substantial portions. The license covers the software. Third-party software, fonts and datasets keep their respective licenses. The project name and brand identify the upstream project. Please distinguish independent deployments from the official Pulsix service.

Grid geometry derived from © OpenStreetMap contributors is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Download the derived OSM extracts from Sources in the hosted map. The [source recipe](prepare.py) describes the transformation. Source: ERCOT public data. Pulsix Grid is independent of ERCOT. [ERCOT Terms of Use](https://www.ercot.com/help/terms).

## Checks

```sh
uv run --locked --group build pytest -q
uv run --locked --group build ruff check prepare.py server.py tests
uv run --locked --group build ruff format --check prepare.py server.py tests
npm test
npm run build
```

For interactive verification, check returned dates under Sources, replay a negative price interval where available, verify search and layer toggles, and drop a local scene. Check the network log for local GETs only during import. Verify the downloaded stage composes alongside its original campus and that the hour range is preserved.

## Metered site demo

After preparing the grid, run `python server.py --demo` to explore three fictional twins with five synthetic meter channels. Start without the flag for the public grid alone. See [the provider contract](OPEN_SOURCE.md) for data quality rules, a release checklist and proposed next contributions. Metered sites are searchable and have a 3D view, interval inspector and daily comparison. The numbered markers can move apart at low zoom to keep nearby sites selectable.
