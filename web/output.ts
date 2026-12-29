import type { Kind } from "./scene/plants.ts";

/** Generation in MW by balancing authority and fuel, for each hour end. */
export type Report = {
  checked: number;
  error: boolean;
  hours: number[];
  areas: Record<string, Record<string, (number | null)[]>>;
};
/** Each plant's balancing authority and nameplate MW by fuel. */
export type Fuels = {
  asOf: string;
  plants: Record<string, [area: string, mw: Record<string, number>]>;
};
export type Estimate = {
  /** Estimated average MW over the hour. */
  mw: number;
  /** Nameplate MW behind the estimate. */
  of: number;
  /** Nameplate MW whose fuel had no report. */
  unknown: number;
  kind: Kind;
};

const kindOf: Record<string, Kind> = {
  COL: "coal",
  NG: "gas",
  OIL: "gas",
  NUC: "nuclear",
  WAT: "hydro",
  PS: "hydro",
  SUN: "solar",
  WND: "wind",
  BAT: "battery",
  OES: "battery",
};

/**
 * How much the plants of a fuel can fall short of its report. Past this the
 * report covers something else, such as batteries within "other".
 */
const slack = 1.2;

/** Areas without a pumped storage report count it as hydro. */
const category = (reports: Report["areas"][string], fuel: string) =>
  fuel === "PS" && !reports.PS ? "WAT" : fuel;

/** Nameplate MW behind each report, by balancing authority and fuel. */
export function capacity(fuels: Fuels, report: Report) {
  const sum: Record<string, Record<string, number>> = {};
  for (const [area, mix] of Object.values(fuels.plants)) {
    const reports = report.areas[area];
    if (!reports) continue;
    const total = (sum[area] ??= {});
    for (const fuel in mix) {
      const key = category(reports, fuel);
      total[key] = (total[key] ?? 0) + mix[fuel];
    }
  }
  for (const area in sum)
    for (const fuel in sum[area]) {
      const reads = report.areas[area][fuel] ?? [];
      if (Math.max(...reads.map((v) => v ?? 0)) > sum[area][fuel] * slack)
        delete sum[area][fuel];
    }
  return sum;
}

/**
 * Shares each area's reported generation across its plants of that fuel by
 * size, never above nameplate. A plant with no reported fuel is left out.
 */
export function estimate(
  fuels: Fuels,
  totals: ReturnType<typeof capacity>,
  report: Report,
  at: number,
) {
  const hour = report.hours.indexOf(at);
  const out = new Map<string, Estimate>();
  if (hour < 0) return out;
  for (const ref in fuels.plants) {
    const [area, mix] = fuels.plants[ref];
    const total = totals[area];
    if (!total) continue;
    let mw = 0,
      of = 0,
      unknown = 0,
      main = "";
    for (const fuel in mix) {
      if (!main || mix[fuel] > mix[main]) main = fuel;
      const key = category(report.areas[area], fuel);
      const reported = report.areas[area][key]?.[hour];
      if (reported == null || !total[key]) {
        unknown += mix[fuel];
        continue;
      }
      of += mix[fuel];
      // Batteries and pumped storage report below zero while they charge.
      mw += mix[fuel] * Math.min(1, Math.max(0, reported) / total[key]);
    }
    if (of) out.set(ref, { mw, of, unknown, kind: kindOf[main] ?? "other" });
  }
  return out;
}

/** An estimate in MW, without more digits than it deserves. */
export const rough = (mw: number) =>
  mw > 0 && mw < 0.1
    ? "under 0.1"
    : mw.toLocaleString("en-US", { maximumFractionDigits: mw < 10 ? 1 : 0 });
