# Pulsix Grid layer SDK v1

**Developer preview.** Add a point layer to the Texas map without editing the ERCOT pipeline or operating a server for the layer. A layer represents one snapshot, one unit and one observation type. A team might map measured weather observations, an estimated charging load or a fictional portfolio of batteries.

## Try the example

1. Follow [Run from source](README.md#run-from-source). Open **Layers → Community layers** and turn on **Wind speed demo**.
2. Select a purple point or use **Inspect a point** with the keyboard. High Plains shows 9.2 m/s. The four stations are fictional. Their timestamp is fixed, so the freshness label changes as time passes.
3. Select **Download layer template**. Edit the JSON in a local text editor, changing the ID, title and points. Use **Add layer JSON** to load it. The file picker under **Import twins** is for building scenes.
4. Turn the layer off and back on. Select **Remove layer** to release its data. Reloading clears all local layers. Bundled examples start disabled.

The layer importer reads JSON in the browser. It never evaluates scripts, follows URLs or sends the file to Pulsix. The base map still polls ERCOT. Coordinates and labels are visible to anyone viewing the screen.

## Minimal local file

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

### Contract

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

## Contribute a bundled layer

1. Start an [issue](https://github.com/Zebrix-Group/pulsix-grid/issues) with the user question, provider, units, data rights and update strategy.
2. In [bundled.ts](web/layers/bundled.ts), use the fictional example as a starting point. Define your object with `satisfies PointLayer` and add it to `bundledLayers`. Prefer a small generator with synthetic inputs. Keep credentials, real customer files and downloaded datasets out of Git.
3. Run `npm test`, `npm run build` and `npm run build:hosted`. Rebuild with `npm run build` before using the local server. The [offline tests](tests/layers.test.mjs) validate every bundled layer. Add domain checks for your values and edge cases.
4. Verify keyboard and pointer selection, metadata, mobile layout and repeated toggles. Submit a focused pull request following [CONTRIBUTING.md](CONTRIBUTING.md).

The host validates registrations, owns all MapLibre resources and converts points to GeoJSON. Each source and circle layer gets a reserved `community-` prefix. Switching a layer off removes both, and removing an active layer clears its inspector. The [renderer](web/layers/render.ts) sends only point IDs and geometry to the map. Labels and values are rendered by React.

Only reviewed, bundled code executes in the viewer. Local layers are data. This preview excludes remote script loading, live provider credentials, lines, polygons, dispatch and building controls. A nearby point provides no evidence of electrical connectivity.
