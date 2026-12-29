import type { Feature, Position } from "geojson";
import type { Directory, Profile } from "../utilityData.ts";
import type { Column } from "./layers.ts";

/** Reported sales and deliveries in MWh. Null when none were reported. */
export function energy(p: Profile) {
  const known = p.sales.flatMap((s) => (s.mwh == null ? [] : [s.mwh]));
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

/** The middle of the counties a utility reports, not an office or a plant. */
export function middle(data: Directory, p: Profile) {
  let x = 0,
    y = 0,
    n = 0;
  for (const id of p.counties) {
    const g = data.counties[id]?.geometry;
    if (!g) continue;
    const rings: Position[] =
      g.type === "Polygon"
        ? g.coordinates[0]
        : g.coordinates.flatMap((c) => c[0]);
    let [west, south, east, north] = [180, 90, -180, -90];
    for (const [lng, lat] of rings) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    x += (west + east) / 2;
    y += (south + north) / 2;
    n++;
  }
  return n ? ([x / n, y / n] as const) : null;
}

export const owners = [
  { name: "Investor owned", color: "#59b4ff" },
  { name: "Cooperative", color: "#ffb84d" },
  { name: "Municipal", color: "#35e08f" },
  { name: "Other public", color: "#c993ff" },
] as const;
export const owner = (type: string) =>
  owners[
    type === "Investor Owned"
      ? 0
      : type === "Cooperative"
        ? 1
        : type === "Municipal"
          ? 2
          : 3
  ];

/** Tallest column in pixels. Heights are in proportion to the measure. */
const tallest = 120;
/** One TWh a year and one MW, in pixels. */
export const perTWh = tallest / 175,
  perMW = tallest / 7000;

export function utilityColumns(data: Directory, keys: string[]): Column[] {
  return keys.flatMap((ref) => {
    const p = data.profiles[ref],
      mwh = energy(p),
      at = mwh ? middle(data, p) : null;
    if (!mwh || !at) return [];
    const pixels = (mwh / 1e6) * perTWh;
    return {
      ref,
      lng: at[0],
      lat: at[1],
      pixels: Math.max(1, pixels),
      width: 1.1 + Math.sqrt(pixels) * 0.26,
      color: owner(p.type).color,
    };
  });
}

export function plantColumns(
  plants: Feature[],
  color: (region: string) => string,
  options: { visible: string[]; solar?: boolean; owned?: Set<string> },
): Column[] {
  const { visible, solar, owned } = options;
  return plants.flatMap((f) => {
    const p = f.properties!;
    const mine = owned?.has(String(p.ref));
    const mw = (solar ? p.solarMW : p.mw) ?? 0;
    if (f.geometry.type !== "Point" || !(mw > 0)) return [];
    if (!mine && !visible.includes(p.region)) return [];
    const pixels = mw * perMW;
    return {
      ref: String(p.ref),
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      pixels: Math.max(0.6, pixels),
      width: (mine ? 1.5 : 0.8) + Math.sqrt(pixels) * 0.17,
      color: owned ? (mine ? "#ffbc4c" : "#5d7672") : color(p.region),
    };
  });
}
