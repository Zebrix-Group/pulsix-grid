# Pulsix Grid layer SDK

**Developer preview.** Add points, lines and polygons from local files or use a reviewed live adapter. Each layer has one unit, one geometry type and one observation type. A team might map measured weather observations, an estimated charging load or a fictional portfolio of batteries.

## Try the example

1. Follow [Run from source](README.md#run-from-source). Open **Layers → Community layers** and turn on **Wind speed demo**.
2. Select a purple point or use **Inspect a point** with the keyboard. High Plains shows 9.2 m/s. The four stations are fictional. Their timestamp is fixed, so the freshness label changes as time passes.
3. Select **Download layer template**. Edit the JSON in a local text editor, changing the ID, title and points. Use **Add layer JSON** to load it. The file picker under **Import twins** is for building scenes.
4. Turn the layer off and back on. Select **Remove layer** to release its data. Reloading clears all local layers. Bundled examples start disabled.

The layer importer reads JSON in the browser. It never evaluates scripts, follows URLs or sends the file to Pulsix. The base map still polls ERCOT. Coordinates and labels are visible to anyone viewing the screen.

## Minimal local file for v1 points

Save this fictional example as `storage.layer.json`. Choose **Add layer JSON**. The example starts enabled and shows a blue dot on the map.

```json
{
  "layerVersion": 1,
  "id": "example-storage",
  "title": "Storage scenario",
  "color": "#56baff",
  "unit": "MWh",
  "source": "Fictional storage demonstration",
  "license": "MIT",
  "observation": "simulated",
  "asOf": "2026-01-15T18:00:00Z",
  "freshForMinutes": 60,
  "points": [
    {
      "id": "west",
      "label": "West battery",
      "coordinates": [-101.8, 32.7],
      "value": 8.5
    }
  ]
}
```

### V1 point contract

See [PointLayer, LayerPoint and parseLayer](web/layers/sdk.ts) for the TypeScript API and runtime checks. Every field above is required. Unknown fields are rejected.

| Field | Rules |
| --- | --- |
| `layerVersion` | Numeric 1. Unsupported versions fail before rendering. |
| `id` | 1–48 lowercase ASCII letters, digits or hyphens, starting with a letter. Layer IDs must be unique in the viewer. Point IDs must be unique within their layer. |
| `title`, point `label` | Plain text, up to 64 and 100 characters respectively. |
| `color`, `unit` | Six-digit hex color including the leading # and a unit up to 20 characters. Use the same units for every point. |
| `source`, `license` | Attribution and data terms, up to 180 and 100 characters. The viewer displays them as text. Verify redistribution rights before contributing. |
| `observation` | One of `measured`, `estimated`, `inferred` or `simulated`. Use separate layers for different evidence types. |
| `asOf`, `freshForMinutes` | UTC instant including seconds and Z. The freshness window is 1–525,600 whole minutes. Future timestamps and stale snapshots are flagged. No automatic refresh or alignment to the ERCOT replay clock. |
| `points` | 1–5,000 points. Each has WGS84 coordinates in **longitude, latitude** order within ±180° and ±85° respectively, plus a finite numeric `value`. Omit missing observations. |

Local file limit is 2 MiB. The catalog accepts up to 12 layers including bundled examples. A layer outside the initial Texas view can be reached with **Inspect a point**.

## Lines, polygons and points in v2

Select **Route demo** or **Study area demo**. These shapes are fictional and do not represent operating conditions, utility boundaries or verified network paths. Click a feature to inspect its value, or choose it in the layer menu to fit the map to its extent.

Choose **Line** or **Polygon** in the template selector, download the file and change its ID before adding your own values. Use the same metadata as a v1 file with `layerVersion` set to **2**. Replace the `points` array with `features`. Each feature carries an ID, label, numeric value and GeoJSON geometry. The outer document is a Pulsix layer, so a raw GeoJSON FeatureCollection requires conversion.

```json
{
  "layerVersion": 2,
  "id": "study-route",
  "title": "Proposed route",
  "color": "#70deff",
  "unit": "km",
  "source": "Fictional planning example",
  "license": "MIT",
  "observation": "simulated",
  "asOf": "2026-01-15T18:00:00Z",
  "freshForMinutes": 60,
  "features": [
    {
      "id": "segment-a",
      "label": "Segment A",
      "value": 42,
      "geometry": {
        "type": "LineString",
        "coordinates": [[-99.6, 31.1], [-99.4, 31.2], [-99.2, 31.25]]
      }
    }
  ]
}
```

Use one geometry type per layer. See the [bundled templates](web/layers/bundled.ts) for all three.

| Geometry | Coordinates |
| --- | --- |
| Point | One `[longitude, latitude]` pair. The v1 point format still works unchanged. |
| LineString | An ordered array of at least two positions. |
| Polygon | An array of rings, exterior first and optional holes after it. Each ring has at least four positions, including the repeated first position. |

For example, a polygon feature can use the following geometry.

```json
{
  "type": "Polygon",
  "coordinates": [[[-100, 31], [-99, 31], [-99, 32], [-100, 32], [-100, 31]]]
}
```

Each path accepts up to 20,000 vertices, each polygon up to 64 rings and each v2 layer up to 50,000 vertices across 1–5,000 features. Split antimeridian crossings. Remove consecutive duplicates. The reader checks coordinate limits, closure and nonzero ring area. Check self-intersections, hole containment and real-world accuracy separately.

## Live adapters

Enable **ERCOT price spread**. Each dot shows a regional comparison at an approximate label anchor. The value is the latest quarter-hour real-time price minus the corresponding hourly day-ahead price in USD/MWh. Positive means the real-time price is higher. Dot size reflects absolute magnitude. Regions without both prices are omitted. The time shown is the real-time interval end. Regional prices cannot establish a building's rate, local power flow or a particular connection.

This overlay follows the latest feed independently of replay. The host polls its existing public endpoint. No extra requests are issued by the adapter. It flags old snapshots, retains the last valid result with a delay warning on failure, and never replaces newer data with an older interval. A correction for the same timestamp is accepted. With no valid data, it displays an unavailable state. Removing or disabling a layer removes its map resources.

### Write an adapter

1. Implement [LiveAdapter](web/layers/live.ts) in a reviewed module. Give it unique metadata, a stable geometry type and a synchronous `read(feeds)` function. Add it to the exported `adapters` list. The reader receives public feed data only. Treat it as read-only.
2. Return `{ asOf, features }` using a source timestamp in UTC and the same feature shape as v2. Use stable IDs across updates. Return `null` when the source is unavailable. Keep missing data distinct from zero.
3. For a new source, propose a host feed integration with attribution, rights, caching and rate limits. The current SDK exposes only feeds the viewer already retrieves. No URLs, credentials, network calls or executable code belong in imported JSON.
4. Add synthetic tests for normal updates, delayed data, duplicate IDs and missing features. [Adapter and geometry tests](tests/geometry-live.test.mjs) show an update in place and recovery from a failed response.

For example, to display the latest real-time price instead of the spread, use this adapter alongside the existing imports in `live.ts`. Register it in the array after defining it.

```ts
const latestNorth: LiveAdapter = {
  geometry: "Point",
  metadata: {
    ...priceSpread.metadata,
    id: "north-rt",
    title: "North real-time price",
    source: "ERCOT · approximate North region label",
    color: "#9bd3ff",
    observation: "measured",
  },
  read({ prices }) {
    const row = prices?.series?.rt.at(-1);
    if (!row || prices?.error || !Number.isFinite(row[1].North)) return null;
    const [longitude, latitude] = profile.anchors.North;
    return {
      asOf: new Date(row[0]).toISOString().replace(".000Z", "Z"),
      features: [{
        id: "north",
        label: "North region",
        value: row[1].North,
        geometry: { type: "Point", coordinates: [longitude, latitude] },
      }],
    };
  },
};
```

## Interconnection queues

Run `uv run --locked --group build python interconnection_queues.py`, then choose **Add layer JSON** and pick `.cache/interconnection-queues.layer.json`. Each dot is a county, sized by the MW of active generation and storage requests. This is proposed capacity: a request may never be built.

- **Total:** the 2026 edition gives 1,841.6 GW across 1,768 counties. Berkeley Lab's report gives over 2,060 GW because it estimates missing storage capacity for some hybrids. The workbook omits those estimates, and so does this layer. The layer total also excludes the requests below.
- **Left out:** 101 requests whose county code is missing or does not match the listed state (about 23.35 GW), and 11 with no positive reported capacity.
- **Sources:** [Berkeley Lab, Queued Up](https://emp.lbl.gov/queues) and U.S. Census Bureau county boundaries.
- **Reuse:** the workbook and generated layer stay in `.cache` on your computer. The MIT license covers the code only. Check the source terms before redistributing the data.

## Contribute a bundled layer

1. Start an [issue](https://github.com/Zebrix-Group/pulsix-grid/issues) with the user question, provider, units, data rights and update strategy.
2. In [bundled.ts](web/layers/bundled.ts), use the fictional example as a starting point. Define your object with `satisfies PointLayer` or `satisfies FeatureLayer` and add it to `bundledLayers`. Prefer a small generator with synthetic inputs. Keep credentials, real customer files and downloaded datasets out of Git.
3. Run `npm test`, `npm run build` and `npm run build:hosted`. Rebuild with `npm run build` before using the local server. The [offline tests](tests/layers.test.mjs) validate every bundled layer. Add domain checks for your values and edge cases.
4. Verify keyboard and pointer selection, metadata, mobile layout and repeated toggles. Submit a focused pull request following [CONTRIBUTING.md](CONTRIBUTING.md).

The host validates registrations, owns all MapLibre resources and converts features to GeoJSON. Each source and style layer gets a reserved `community-` prefix. Switching a layer off removes both, and removing an active layer clears its inspector. The [renderer](web/layers/render.ts) sends only feature IDs, numeric values and geometry to the map. Labels and values are rendered by React.

Only reviewed, bundled code executes in the viewer. Local layers are data. This preview excludes remote script loading, live provider credentials, dispatch and building controls. A nearby point provides no evidence of electrical connectivity.
