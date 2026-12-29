import { ids, type ISO } from "./region.ts";
import type { Pair } from "./model.ts";

export type Overview = {
  checked: number;
  error: boolean;
  areas: Record<ISO | "national", Pair<number>[]>;
};
/** Milliseconds until the next request, sooner after a failure. */
export const retryDelay = (failures: number) =>
  failures ? Math.min(300000, 5000 * 3 ** (failures - 1)) : 300000;

export function selection(query: string) {
  const raw = new URLSearchParams(query).get("isos");
  return raw === null ? ids : ids.filter((id) => raw.split(",").includes(id));
}

export function comparison(
  data: Overview | undefined,
  selected: ISO[],
  hours?: number[],
) {
  const us = data?.areas.national ?? [];
  const ends: [number, number | null][] = hours
    ? hours.map((t) => [t, us.find((p) => p[0] === t)?.[1] ?? null])
    : us;
  const rows = ends.map(([t, total]) => {
    const readings = Object.fromEntries(
      ids.map((k) => [k, data?.areas[k]?.find((p) => p[0] === t)?.[1] ?? null]),
    ) as Record<ISO, number | null>;
    const sum =
      selected.length && selected.every((k) => readings[k] != null)
        ? selected.reduce((v, k) => v + readings[k]!, 0)
        : null;
    return { t, total, readings, sum };
  });
  return rows.slice(-24);
}
