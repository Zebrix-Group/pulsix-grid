/** Join prospective issues by UTC delivery end. Never sum a partial footprint. */
export const HOUR = 3600000;
export const names = {
  actual: "Actual",
  weather: "Chronos-2 + weather",
  chronos: "Chronos-2",
  timesfm: "TimesFM 2.5",
  bolt: "Chronos-Bolt",
  hold: "Persistence",
  iso: "Operator",
} as const;
export type Key = keyof typeof names;
export const keys = Object.keys(names) as Key[];
export const colors: Record<Key, string> = {
  actual: "#f4faf6",
  weather: "#22ff88",
  chronos: "#53bcff",
  timesfm: "#c9a2ff",
  bolt: "#ffb47e",
  hold: "#96a7a0",
  iso: "#f5c44d",
};
type MW = Record<string, number | null>;
type Target = {
  end: number;
  iso: MW;
  models: Partial<Record<Key, MW>>;
  actual?: MW;
};
type Issue = { issued: number; cutoff: number; targets: Target[] };
export type Data = {
  market: string;
  version: string;
  latest: Issue;
  recent: Issue[];
  board: Record<string, unknown>;
  timeline?: {
    issues: Issue[];
    observations: Record<number, MW>;
    minutes: number;
  };
};
export type Row = {
  end: number;
  values: Partial<Record<Key, number>>;
  issued?: number;
  cutoff?: number;
  lead?: number;
};
export function hourly(d: Data, series: string, horizon: number) {
  const out = new Map<number, Row>();
  const row = (end: number) => {
    if (!out.has(end)) out.set(end, { end, values: {} });
    return out.get(end)!;
  };
  for (const [time, v] of Object.entries(d.timeline?.observations ?? {})) {
    const n = v[series];
    if (typeof n === "number" && Number.isFinite(n))
      row(Number(time)).values.actual = n;
  }
  const issues = d.timeline?.issues ?? [...d.recent, d.latest];
  for (const i of issues)
    for (const [h, t] of i.targets.entries()) {
      if (typeof t.actual?.[series] === "number")
        row(t.end).values.actual = t.actual[series]!;
      if (
        (horizon && h + 1 !== horizon) ||
        i.issued >= t.end - HOUR ||
        i.cutoff > i.issued
      )
        continue;
      const current = row(t.end);
      if (current.issued != null && current.issued >= i.issued) continue;
      const values: Row["values"] = {};
      if (current.values.actual != null) values.actual = current.values.actual;
      for (const k of keys) {
        if (k === "actual") continue;
        const value = (k === "iso" ? t.iso : t.models[k])?.[series];
        if (typeof value === "number" && Number.isFinite(value))
          values[k] = value;
      }
      out.set(t.end, {
        end: t.end,
        issued: i.issued,
        cutoff: i.cutoff,
        lead: h + 1,
        values,
      });
    }
  return out;
}
export function combine(maps: Map<number, Row>[], hours: number) {
  const ends = [...new Set(maps.flatMap((m) => [...m.keys()]))].sort(
    (a, b) => a - b,
  );
  const last = ends.at(-1);
  if (!last || !maps.length) return [];
  const output: Row[] = [];
  for (const end of ends) {
    if (end <= last - hours * HOUR) continue;
    const parts = maps.map((m) => m.get(end));
    const same = parts.every((v) => v?.lead === parts[0]?.lead);
    const values: Row["values"] = {};
    for (const key of keys) {
      if (key !== "actual" && !same) continue;
      if (parts.every((v) => Number.isFinite(v?.values[key])))
        values[key] = parts.reduce((a, v) => a + v!.values[key]!, 0);
    }
    if (!Object.keys(values).length) continue;
    const hasForecast = keys.some((k) => k !== "actual" && values[k] != null);
    output.push({
      end,
      values,
      ...(hasForecast
        ? {
            lead: parts[0]!.lead,
            issued: Math.max(...parts.map((x) => x!.issued!)),
            cutoff: Math.min(...parts.map((x) => x!.cutoff!)),
          }
        : {}),
    });
  }
  return output;
}
export function csv(
  rows: Row[],
  scope: string,
  series: string,
  visible: Key[],
) {
  const iso = (n?: number) => (n ? new Date(n).toISOString() : "");
  const source =
    scope === "caiso-5m"
      ? "California ISO - Today's Outlook https://www.caiso.com/todays-outlook/supply"
      : ["ercot-5m", "texas"].includes(scope)
        ? "ERCOT public data"
        : scope === "national"
          ? "ERCOT and U.S. EIA-930"
          : "U.S. EIA-930";
  const columns = visible.filter((k) => k !== "actual");
  return [
    [
      "generation_source",
      "market",
      "series",
      "end_utc",
      "last_issue_utc",
      "earliest_cutoff_utc",
      "horizon",
      "actual_mw",
      ...columns.flatMap((k) => [k + "_mw", k + "_error_mw"]),
    ],
    ...rows.map((r) => [
      source,
      scope,
      series,
      iso(r.end),
      iso(r.issued),
      iso(r.cutoff),
      r.lead,
      r.values.actual,
      ...columns.flatMap((k) => {
        const a = r.values.actual,
          v = r.values[k];
        return [v, a != null && v != null ? Number((v - a).toFixed(3)) : null];
      }),
    ]),
  ]
    .map((a) => a.join(","))
    .join("\r\n");
}
