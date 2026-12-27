import { intervalMs, type IntervalAdapter } from "./intervals.ts";

export const csvHeader = "interval_start,import_kwh,quality";

// This profile uses three scalar fields. Quoting a whole field is optional.
// No field in the profile can contain a comma, double quote or line break.
function fields(line: string) {
  return line
    .split(",", 4)
    .map((value) => value.trim().replace(/^"([^"]*)"$/, "$1"));
}

function timestamp(value: string, row: number) {
  const match =
    /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):(00|15|30|45)(?::00)?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.exec(
      value,
    );
  if (!match || match[4] === "-00:00")
    throw Error(
      `Line ${row} needs a quarter-hour start with Z or a UTC offset.`,
    );
  const midnight = Date.parse(match[1]);
  if (
    !Number.isFinite(midnight) ||
    new Date(midnight).toISOString().slice(0, 10) !== match[1]
  )
    throw Error(`Line ${row} has an invalid calendar date.`);
  return Date.parse(value);
}

export const csvAdapter: IntervalAdapter = {
  version: 1,
  id: "pulsix.interval-csv",
  unit: "kWh",
  intervalMinutes: 15,
  *read(text) {
    const [header, ...lines] = text
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/, 50002);
    if (lines.length > 50000)
      throw Error("Limit the file to 50,000 lines after the header.");
    if (fields(header).join(",") !== csvHeader)
      throw Error("Use the three headers shown above in that order.");
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      const [start, energy, quality, ...extra] = fields(line);
      if (extra.length || !start || !energy || !quality)
        throw Error(`Line ${i + 2} needs exactly three values.`);
      if (!/^\d+(?:\.\d{1,6})?$/.test(energy) || Number(energy) > 1e9)
        throw Error(
          `Line ${i + 2} needs nonnegative import kWh up to one billion with at most six decimal places.`,
        );
      if (quality !== "measured" && quality !== "estimated")
        throw Error(`Line ${i + 2} needs measured or estimated quality.`);
      yield {
        startMs: timestamp(start, i + 2),
        importKwh: Number(energy),
        quality,
      };
    }
  },
};

export function exampleCsv() {
  const rows = [csvHeader];
  // A full winter day followed by one with a gap and a repeated row.
  for (let i = 0; i < 192; i++) {
    if (i === 122) continue;
    const time = new Date(Date.UTC(2026, 0, 15, 6) + i * intervalMs)
      .toISOString()
      .replace(".000Z", "Z");
    const kwh = i % 96 >= 32 && i % 96 < 72 ? "1.5" : "0.25";
    const row = [time, kwh, i === 40 ? "estimated" : "measured"].join(",");
    rows.push(row);
    if (i === 173) rows.push(row);
  }
  return rows.join("\n");
}
