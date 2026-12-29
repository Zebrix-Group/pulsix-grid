import type { Feature } from "geojson";
import type { Pair } from "../model.ts";

export const kinds = {
  wind: { name: "Wind", color: "#53d6ff" },
  solar: { name: "Solar", color: "#ffc53d" },
  battery: { name: "Battery", color: "#b98cff" },
  gas: { name: "Gas & oil", color: "#ff7a45" },
  coal: { name: "Coal", color: "#a7aeb4" },
  nuclear: { name: "Nuclear", color: "#5dff9b" },
  hydro: { name: "Hydro", color: "#3f7dff" },
  other: { name: "Other", color: "#d9a7a0" },
};
export type Kind = keyof typeof kinds;

const rules: [RegExp, Kind][] = [
  [/wind/i, "wind"],
  [/solar/i, "solar"],
  [/batter/i, "battery"],
  [/nuclear/i, "nuclear"],
  [/coal/i, "coal"],
  [/hydro/i, "hydro"],
  [/natural gas|petroleum|other gas/i, "gas"],
];
export function kind(technology: unknown): Kind {
  let list = technology;
  if (typeof list === "string" && list.startsWith("["))
    try {
      list = JSON.parse(list);
    } catch {
      return "other";
    }
  const first = Array.isArray(list) ? list[0] : list;
  return rules.find(([r]) => r.test(String(first ?? "")))?.[1] ?? "other";
}

/** Screen height at the overview. Linear, so twice the MW is twice as tall. */
export const columnPixels = (mw: number) =>
  Number.isFinite(mw) && mw > 0 ? mw * 0.05 : 0;

/** Beam for an RT price. Null means there is no reading to draw. */
export function beam(price: number | null | undefined) {
  if (price == null || !Number.isFinite(price)) return null;
  const color =
    price < 0
      ? "#4d7dff"
      : price < 30
        ? "#2ee6c5"
        : price < 60
          ? "#b7f04a"
          : price < 100
            ? "#ffb02e"
            : "#ff4668";
  return { color, pixels: 24 + Math.min(200, Math.abs(price)) * 0.8 };
}

/** Market-wide output at a time as a share of the loaded peak. */
export function share(
  rows: Pair<number[]>[] | undefined,
  at: number,
  column: number,
  // Hourly markets report up to an hour apart.
  oldest = 900000,
) {
  const row = rows?.findLast(([t]) => t <= at);
  if (!rows || !row || at - row[0] > oldest) return null;
  const peak = Math.max(...rows.map(([, v]) => v[column]));
  return peak > 0 ? Math.max(0, row[1][column] / peak) : 0;
}

type Screen = [number, number];
export function pickColumn<T extends { base: Screen; top: Screen }>(
  columns: T[],
  [x, y]: Screen,
  reach: number,
) {
  let best: T | undefined,
    closest = reach;
  for (const c of columns) {
    const dx = c.top[0] - c.base[0],
      dy = c.top[1] - c.base[1];
    const t = Math.max(
      0,
      Math.min(
        1,
        ((x - c.base[0]) * dx + (y - c.base[1]) * dy) /
          (dx * dx + dy * dy || 1),
      ),
    );
    const d = Math.hypot(x - c.base[0] - t * dx, y - c.base[1] - t * dy);
    if (d < closest) {
      closest = d;
      best = c;
    }
  }
  return best;
}

/** Nameplate MW by kind, largest first. Each plant counts once. */
export function installed(plants: Feature[]) {
  const sums = new Map<Kind, { kind: Kind; mw: number; plants: number }>();
  for (const { properties: p } of plants) {
    if (!p || !(p.mw > 0)) continue;
    const type = kind(p.technology);
    const sum = sums.get(type) ?? { kind: type, mw: 0, plants: 0 };
    sum.mw += p.mw;
    sum.plants++;
    sums.set(type, sum);
  }
  return [...sums.values()].sort((a, b) => b.mw - a.mw);
}
