import { ids, type ISO } from "./region.ts";
export type CarbonPoint = {
  end: number;
  intensity: number;
  generationMWh: number;
  estimatedKg: number;
  unmodeledMWh: number;
  fossilMWh: number;
};
export type CarbonReport = {
  areas: Record<ISO | "national", CarbonPoint[]>;
  checked: number;
  error: boolean;
  units: string;
};

export function carbonTimeline(data: CarbonReport, area: ISO | "national") {
  const series = data.areas[area];
  if (area !== "national") return series;
  // Use one shared observation time. If an ISO is missing, keep the
  // independent Lower 48 series and show a gap for that ISO.
  const latest = series.at(-1);
  if (!latest) return [];
  const common = series.findLast((p) =>
    ids.every((id) => data.areas[id].some((x) => x.end === p.end)),
  );
  if (!common || latest.end - common.end > 3 * 3600000) return series;
  return series.filter((p) => p.end <= common.end);
}

export function carbonAt(
  data: CarbonReport,
  area: ISO | "national",
  end: number,
) {
  return data.areas[area].find((p) => p.end === end);
}

export function share(point: CarbonPoint, value: number) {
  const pct = (100 * value) / point.generationMWh;
  return pct > 0 && pct < 0.05 ? "<0.1%" : pct.toFixed(1) + "%";
}
