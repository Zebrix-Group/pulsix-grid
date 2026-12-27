# Local interval preview and adapter SDK

This is the first developer preview of the [Phase 2 SDK](ROADMAP.md). It covers a single channel of electricity imports. The map layer API, site binding and other regional clocks are separate work.

## Try it in the viewer

Follow [Run from source](README.md#run-from-source). Open **Layers → Preview meter CSV → Try example**. The two synthetic dates cover 191 unique readings. The first day has 74 kWh of imports and 6 kW of peak demand, including an estimate. The second has one repeated row and one gap. Its total and peak are withheld.

Use **Choose CSV** or drop one file inside the open dialog. The browser checks it locally. **Clear** or close the dialog to discard the report. The preview never sends the file, saves it in browser storage, attaches it to a building or joins it with market prices. The map can still poll public feeds independently.

### File format

Use UTF-8 with LF or CRLF and the header below. This synthetic fragment shows the repeated clock hour on a Central fall-back day. These two readings are an hour apart.

```csv
interval_start,import_kwh,quality
2026-11-01T01:15:00-05:00,0.250,measured
2026-11-01T01:15:00-06:00,0.375,estimated
```

- **interval_start** is the beginning of an elapsed quarter-hour. Use `YYYY-MM-DDTHH:mm` with optional `:00` seconds and a required `Z` or known numeric UTC offset. Convert interval-ending timestamps before importing. Accepted instants span 1970 through 2100 UTC.
- **import_kwh** is interval energy between 0 and 1 billion kWh with up to six decimal places. Decimal point only. Keep exports, instantaneous kW and net readings out of this channel.
- **quality** must be `measured` or `estimated`. Preserve the source flag. Inferred or simulated series need a separate adapter and distinct display.
- Each field can be wrapped in double quotes. Embedded quotes, commas, multiline fields and extra columns are unsupported. Blank lines are ignored. Omit identifiers, addresses and account details.
- Limits are 2 MiB, 40,000 readings, 50,000 lines after the header and 366 consecutive Central dates. Split larger inputs at local day boundaries.

### How coverage works

The preview groups by UTC instant, then reports every local date from the first reading to the last in America/Chicago. A day spans 92, 96 or 100 quarter-hours. Exact repeats count once. Conflicting values or quality flags require correction. Missing slots include the edges of partial days and entirely absent days inside the range.

On complete days, import is the sum of kWh. Peak is four times the largest quarter-hour kWh. An asterisk marks a day containing estimates. A dash means incomplete coverage. A measured zero is still a reading.

## Build another adapter

Implement [IntervalAdapter](web/intervals.ts) in a reviewed TypeScript module alongside [the CSV adapter](web/intervalCsv.ts). This example generates one synthetic day with a constant 1 kW demand.

```ts
import { intervalMs, previewIntervals, type IntervalAdapter } from "./intervals.ts";

const synthetic: IntervalAdapter = {
  version: 1,
  id: "example.constant",
  unit: "kWh",
  intervalMinutes: 15,
  *read() {
    for (let i = 0; i < 96; i++) {
      yield {
        startMs: Date.UTC(2026, 0, 15, 6) + i * intervalMs,
        importKwh: 0.25,
        quality: "measured" as const, // fictional source flag
      };
    }
  },
};
const report = previewIntervals(synthetic, "");
// report.days[0].totalKwh === 24
```

Return normalized readings in any order. Fail on ambiguous units, timestamps, quality or channel selection. Never include raw input or file names in errors. Keep the adapter pure and synchronous. Only include reviewed modules at build time. This interface provides no sandbox for third-party code.

Run `npm test` and `npm run build`. Add tests like [these generated cases](tests/intervals.test.mjs). For browser verification, load the local map, open the preview, set the network offline and clear the network log. Select a synthetic file, check the report, close with Escape and reopen. Confirm that no request carries the file name or contents and no previous report remains.

Next steps include [Green Button](https://github.com/Zebrix-Group/pulsix-grid/issues/8) and [explicit site binding](https://github.com/Zebrix-Group/pulsix-grid/issues/7).
