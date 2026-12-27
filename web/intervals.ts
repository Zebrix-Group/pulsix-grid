import { localDate } from "./meter.ts";

export const intervalMs = 15 * 60 * 1000;
export const maxBytes = 2 * 1024 * 1024;
const maxRows = 40000;
const maxDays = 366;

export type Reading = {
  startMs: number;
  importKwh: number;
  quality: "measured" | "estimated";
};

// First SDK extension point. Bundle reviewed adapters with the viewer.
export interface IntervalAdapter {
  readonly version: 1;
  readonly id: string;
  readonly unit: "kWh";
  readonly intervalMinutes: 15;
  read(text: string): Iterable<Reading>;
}

export type DayCoverage = {
  date: string;
  slots: number;
  received: number;
  estimates: number;
  duplicates: number;
  totalKwh: number | null;
  peakKw: number | null;
};

export function previewIntervals(adapter: IntervalAdapter, text: string) {
  if (
    adapter.version !== 1 ||
    adapter.unit !== "kWh" ||
    adapter.intervalMinutes !== 15
  )
    throw Error("Expected a v1 adapter for 15-minute import kWh.");
  if (new TextEncoder().encode(text).length > maxBytes)
    throw Error("Choose a file up to 2 MiB.");

  const values = new Map<number, Reading>();
  const duplicates = new Map<number, number>();
  let rows = 0,
    first = Infinity,
    last = -Infinity;
  for (const reading of adapter.read(text)) {
    if (++rows > maxRows) throw Error("Limit the file to 40,000 readings.");
    const { startMs, importKwh, quality } = reading;
    if (
      !Number.isSafeInteger(startMs) ||
      startMs % intervalMs !== 0 ||
      startMs < 0 ||
      startMs >= Date.UTC(2101, 0, 1) ||
      !Number.isFinite(importKwh) ||
      importKwh < 0 ||
      importKwh > 1e9 ||
      (quality !== "measured" && quality !== "estimated")
    )
      throw Error(`Reading ${rows} is outside the interval format.`);
    const previous = values.get(startMs);
    if (previous) {
      if (previous.importKwh !== importKwh || previous.quality !== quality)
        throw Error(
          `Conflicting duplicate at reading ${rows}. Resolve the difference before previewing.`,
        );
      duplicates.set(startMs, (duplicates.get(startMs) ?? 0) + 1);
      continue;
    }
    values.set(startMs, { startMs, importKwh, quality });
    first = Math.min(first, startMs);
    last = Math.max(last, startMs);
  }
  if (!values.size)
    throw Error("Include at least one interval after the header.");

  // Walk elapsed time, even through wholly absent days and repeated civil hours.
  const startDate = localDate(first),
    endDate = localDate(last);
  if (Date.parse(endDate) - Date.parse(startDate) >= maxDays * 86400000)
    throw Error("Preview up to 366 consecutive Central dates at a time.");
  while (localDate(first - intervalMs) === startDate) first -= intervalMs;
  while (localDate(last + intervalMs) === endDate) last += intervalMs;

  const days: DayCoverage[] = [];
  let missing = 0,
    estimated = 0;
  for (let t = first; t <= last;) {
    const date = localDate(t);
    let slots = 0,
      received = 0,
      estimates = 0,
      repeats = 0,
      total = 0,
      peak = 0;
    do {
      slots++;
      const r = values.get(t);
      if (r) {
        received++;
        repeats += duplicates.get(t) ?? 0;
        estimates += Number(r.quality === "estimated");
        total += r.importKwh;
        peak = Math.max(peak, 4 * r.importKwh);
      }
      t += intervalMs;
    } while (t <= last && localDate(t) === date);
    const complete = slots === received;
    days.push({
      date,
      slots,
      received,
      estimates,
      duplicates: repeats,
      totalKwh: complete ? total : null,
      peakKw: complete ? peak : null,
    });
    missing += slots - received;
    estimated += estimates;
  }
  return {
    adapter: adapter.id,
    days,
    missing,
    estimated,
    duplicates: rows - values.size,
    unique: values.size,
  };
}
