# Living Texas: design and plan

**Intent.** Give the public and contributors a grid they can fly through. Texas first, in the browser, on any laptop. Review it, adjust it, then expand to the other markets.

**Goals.** Real terrain, sunlight that follows the market clock, plants with height, prices with presence, towers and wires up close, and one-click scenes. **Non-goals.** Omniverse streaming, national coverage, power flow simulation and a language guide. Each gets its own design. **Anti-goals.** Anything that looks like live flow on a line, any hidden slowdown of the flat map, and any request that reveals where a visitor is looking.

## Approaches

1. **Extend the MapLibre map with a three.js layer (chosen).** Keeps search, layers, replay and imports. Runs without a GPU server.
2. **Omniverse first.** Better looking, but needs an RTX GPU per live scene and shuts out most contributors.
3. **A new globe engine.** Most freedom, but rebuilds everything the viewer already does.

## Decisions

- Opt-in: the **3D** button or `?view=3d`, Texas only. Other markets keep the camera tilt. three.js loads only when 3D opens.
- **Terrain** is one fixed file for the whole state, loaded in full. No tile request depends on the viewport, which keeps imported site locations private. Source: AWS Terrain Tiles.
- **Columns**: height is linear in nameplate MW, color is technology. Wind and solar columns brighten with ERCOT-wide output. They never claim plant output.
- **Prices** are beams at the existing approximate callouts. A continuous surface would invent prices between zones, so there isn't one.
- **Towers** stand on mapped line vertices. The median 345 kV gap is 276 m, consistent with real spans. Shape, height and sag are typical for the voltage and labeled illustrative.
- **Plant and substation models** are illustrative arrangements at the mapped point.
- **No moving particles on lines.** There is no public line telemetry.
- `prefers-reduced-motion` removes the camera flight and rotor spin.
- If elevation is missing, 3D still works on flat ground.

## Second round, December 29

- **Ground** is ESA WorldCover's Sentinel-2 composite, about 130 m statewide and 10 m around the largest plants. Sharper 1 m aerial photos would need a paid bucket or a tile service that sees where visitors look.
- **Equipment** comes from Overture Maps: turbines, solar rows, yards, transformers, tanks and buildings at large plants. Illustrative layouts remain only where nothing is mapped.
- Imagery and equipment ship as whole files, for the same privacy reason as terrain. Without them 3D looks as it did in the first round.
- **Shadows** are flattened copies on level ground. Towers beyond 2.4 km drop their bracing and shadows.
- Flat map layers are grouped in 3D because MapLibre caches only 30 draped textures. `World.climb` works around a MapLibre 5.24 flight bug at high elevations. Remove it once fixed upstream.
- **Radar** moved from the Iowa State N0R composite to NOAA MRMS. Playback dissolves between measured scans and never moves echoes.

## Third round, December 29: national

- **One settings file.** `scenes.json` holds the terrain frame, imagery zoom and close-up budget of each market. The builders and the viewer read the same numbers.
- **Globe.** MapLibre's globe projection carries the national map. `web/globe/projection.ts` places columns, radar and night on it, and keeps heights continuous while the globe flattens near zoom 12. It is the default national view. `view=flat` and embedded frames open the flat map.
- **Sky** is a second small canvas behind the map, so it can move without redrawing the map. It turns with the camera, runs at half rate, rests when zoomed in and holds still under reduced motion. It is not a star chart.
- **Plants** are one instanced draw. Heights are proportional to MW, so small plants stay dots.
- **Utilities** stand at the middle of their reporting counties because EIA-861 gives counties, not addresses. Those without reported MWh get no column. No arcs join a utility to its plants, since ownership is not power flow.
- **Radar** lifts by echo strength in pixels, not metres, because reflectivity has no single altitude. Market views show only the latest scan and fade it near the ground.
- **Imagery** is coarser in the large markets to keep each download reasonable.
- **Buildings** come from one pass over the source blocks that hold any large plant. One query per plant read many times more.

- **Sunlight** keeps real time on Latest and follows the hour, interval or radar scan otherwise. The label always names the time, since demand is older than the sun.
- **Estimated output** shares each balancing authority's hourly fuel report by nameplate. It has its own day because generation arrives about a day after demand, and it turns radar off because the two are never from the same hour. Missing reports remove a column.

## Files

| File                              | Responsibility                                          |
| --------------------------------- | ------------------------------------------------------- |
| `prepare.py`, `elevation.mjs`     | Fetch elevation tiles, pack one PNG per region          |
| `scenes.json`                     | Terrain frame and imagery detail per market             |
| `web/globe/projection.ts`         | Shader and screen placement on the globe                |
| `web/globe/layers.ts`             | Column and night layers                                 |
| `web/globe/columns.ts`            | Column sizes and utility positions (pure)               |
| `plant_fuels.py`, `web/output.ts` | Plant MW by fuel, and the output estimate (pure)        |
| `web/useOutput.ts`                | Loads the estimate and keeps the clock                  |
| `web/globe/space.ts`              | Decorative animated sky                                 |
| `web/globe/Globe.tsx`             | Enable and disable the globe, stops, key                |
| `web/scene/sun.ts`                | Sun position and daylight (pure)                        |
| `web/scene/terrain.ts`            | Elevation grid, sampling, MapLibre protocol             |
| `web/scene/structures.ts`         | Tower specs, nearby vertex index, wire sag (pure)       |
| `web/scene/plants.ts`             | Technology classes, column sizes, screen picking (pure) |
| `web/scene/models.ts`             | three.js geometry for towers and plants                 |
| `web/scene/world.ts`              | The custom map layer: columns, beams, near scene        |
| `web/scene/Scene.tsx`             | Enable and disable 3D, scenes, legend                   |

## Tasks

- [x] Elevation pack and hosted cache rule, with tests
- [x] Pure modules, test first
- [x] Models and map layer
- [x] App wiring, picking, scenes and legend
- [x] Browser check on desktop, phone and reduced motion, with full CI
- [x] README guide

## Review focus

- Price is negative or missing: short blue beam, or no beam.
- Voltage is unknown: a small pole, not a 345 kV tower.
- Elevation file is missing or malformed: flat 3D with no error loop.
- Leaving 3D restores the flat map exactly.
- Two lines share a vertex: one tower.
