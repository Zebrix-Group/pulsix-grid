# Pulsix Grid Twin Standard v1

**Draft for contributor review.** A `scene.json` file describes a building or campus and optional simulated hourly demand. A designer can export a footprint, an energy modeler can add a scenario and a researcher can replay it in the same viewer.

[JSON Schema, Draft 2020-12](twin-v1.schema.json) · [Synthetic office generator](example.ts) · [Tests](../tests/twin.test.mjs) · [Discuss v1](https://github.com/Zebrix-Group/pulsix-grid/issues/5)

## Try a fictional office

Build the viewer using the [source instructions](../README.md#run-from-source). Under **Layers**, select **Download v1 example**, then **Import twins** and choose the downloaded file. Select **shifted** and move to simulation hour 16. The example shifts 8 kWh from hour 16 to hour 20. Mean power falls from 45 to 37 kW in hour 16 and rises from 12 to 20 kW in hour 20. Its total energy is unchanged. These are invented scenarios.

With Node 24, you can generate and check the same scene without downloading the Texas map. Run these commands from the repository root.

```sh
npm ci
node standard/example.mjs
node standard/check.mjs scene.json
```

The generator refuses to overwrite an existing file. The checker reads one local file and exits with 0 for a valid v1 document, 1 for invalid input or 2 for incorrect usage. It prints a section and a schema rule on validation errors. Never paste customer scenes into online validators or public issues.

## Smallest useful scene

```json
{
  "twinVersion": 1,
  "site": {
    "key": "test-office",
    "name": "Fictional office",
    "origin": { "latitude": 30.27, "longitude": -97.74 },
    "footprints": [
      { "ring": [[0, 0], [36, 0], [36, 24], [0, 24]], "height": 9 }
    ]
  }
}
```

## Exchange rules

The [schema](twin-v1.schema.json) defines field types, cardinalities and limits. The file must be UTF-8 JSON. The viewer and local checker accept files up to 12,000,000 bytes.

| Field | Meaning |
| --- | --- |
| `twinVersion` | Integer 1. Choose the reader by this value before interpreting any other fields. |
| `site.key` | Stable opaque key, 1–128 ASCII characters, starting with a letter or digit. Subsequent characters may also include dots, underscores and hyphens. Reimporting a matching key replaces that local scene. |
| `site.name` | Display label of up to 160 characters. Use fictional labels for shared examples. |
| `site.origin` | WGS84 decimal degrees. Longitude within ±180°, latitude within ±85°. Pick a point near the building. |
| `site.footprints` | 1–2,000 buildings. Each exterior ring uses local `[east, north]` offsets in metres, within ±50,000 m. Height is metres above ground, positive and at most 1,500 m. |
| `site.parcels` | Optional array of rings in the same coordinate frame. |
| `site.trees` | Optional array of `[east, north, crownRadius]` in metres with a radius of 1–15 m. |
| `replay.lanes` | Optional simulation scenarios keyed by a short name. Each lane has a `kw` array of 1–8,784 finite hourly average power values. Index 0 is simulation hour 1. Positive means net consumption and negative means net export. |

Trace a perimeter in order, preferably counterclockwise. Include each corner once. The reader appends the first point to close the ring. One footprint represents a single exterior without holes. Producers should check distinct corners, nonzero area, self-intersections and projection accuracy separately. Structural validation cannot establish physical accuracy or connectivity.

For example, a producer may add this top-level field alongside `site` and `twinVersion`.

```json
{ "replay": { "lanes": { "baseline": { "kw": [12, 14, 18] } } } }
```

The simulation clock has no calendar alignment to ERCOT. Store only modeled values here. Keep meter records, device credentials, private identifiers and control endpoints outside this file. A valid scene can still disclose sensitive locations and names. Review it before sharing. The [interval adapter](../INTERVALS.md) handles meter previews separately.

## Migrate an existing scene

The viewer still opens unversioned files through the original parser. The strict checker accepts only declared v1 documents. A scene with an unknown or malformed `twinVersion` must fail instead of falling back to legacy parsing.

For an old scene that already uses the geometry and units above, create a separate file by selecting only the exchange fields.

```js
const { key, name, origin, footprints } = legacy.site;
const v1 = { twinVersion: 1, site: { key, name, origin, footprints } };
```

Inspect nested objects for extra fields. Convert units, remove repeated closing vertices and rename incompatible keys before running the checker. Add optional parcels, trees and modeled lanes only after their semantics match. Preserve the original files. Extensions require a new schema proposal and compatibility tests. Pin a release or commit for reproducible checks.

## Implement a reader

Any Draft 2020-12 validator can use the schema offline. The viewer uses Ajv at build time to produce a standalone module. Run `npm run compile:twin` after changing the schema if using Vite directly. Tests and both builds run that step automatically. Avoid committing the generated validator.

EnergyPlus outputs must be converted to hourly average kW before export. OpenUSD stages stay alongside the owner's files. The viewer exports nearby grid context in the same local metre frame. No external model, remote resource, or building control is required to render a scene.
