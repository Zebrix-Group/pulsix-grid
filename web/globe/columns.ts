import type { Feature, MultiPolygon, Polygon, Position } from "geojson";
import type { Directory, Profile, Shapes } from "../utilityData.ts";
import type { Estimate } from "../output.ts";
import { kinds } from "../scene/plants.ts";
import type { Column } from "./layers.ts";

/** Reported sales and deliveries in MWh. Null when none were reported. */
export function energy(p: Profile) {
  return sum(p.sales.map((s) => s.mwh));
}

/** The middle of a shape's bounds. Alaska's far islands cross 180°. */
function center(g: Polygon | MultiPolygon) {
  const rings: Position[] =
    g.type === "Polygon"
      ? g.coordinates[0]
      : g.coordinates.flatMap((c) => c[0]);
  const crosses =
    rings.some(([lng]) => lng > 90) && rings.some(([lng]) => lng < -90);
  let [west, south, east, north] = [540, 90, -540, -90];
  for (const [x, lat] of rings) {
    const lng = crosses && x > 0 ? x - 360 : x;
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [(west + east) / 2, (south + north) / 2] as const;
}

/**
 * The middle of a utility's service area when its outline is loaded, or of
 * the counties or community it reports. Never an office or a plant.
 */
export function middle(data: Directory, p: Profile, area?: Shapes[string]) {
  if (area) return center(area);
  let x = 0,
    y = 0,
    n = 0;
  for (const id of p.counties) {
    const g = data.counties[id]?.geometry;
    if (!g) continue;
    const [lng, lat] = center(g);
    x += lng;
    y += lat;
    n++;
  }
  if (n) return [x / n, y / n] as const;
  const [, lng, lat] = p.referencePlace ?? [];
  return lng == null || lat == null ? null : ([lng, lat] as const);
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

const sum = (values: (number | null | undefined)[]) => {
  const known = values.filter((v) => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};
const amount = (v: number, digits = 0) =>
  v.toLocaleString("en-US", { maximumFractionDigits: digits });
type Measure = {
  name: string;
  /** Null when the utility did not report it. */
  value: (p: Profile) => number | null;
  /** Pixels for one unit. */
  scale: number;
  text: (v: number) => string;
  note: string;
};
/** What a utility's column can stand for. All are 2025 annual reports. */
export const measures = {
  energy: {
    name: "Electricity",
    value: energy,
    scale: perTWh / 1e6,
    text: (v) => amount(v / 1e6, 1) + " TWh a year",
    note: "electricity sold or delivered in 2025. A delivery company and its retailers can report the same electricity",
  },
  customers: {
    name: "Customers",
    value: (p) => sum(p.sales.map((s) => s.customers)),
    scale: tallest / 6e6,
    text: (v) => amount(v) + " customers",
    note: "customers in 2025. A delivery company and its retailers can report the same customers",
  },
  price: {
    name: "Home price",
    value: (p) => {
      const full = p.sales.filter((s) => s.service === "Bundled");
      return full.length === 1 ? (full[0].rates[0] ?? null) : null;
    },
    scale: tallest / 60,
    text: (v) => v.toFixed(1) + "¢ per kWh, home average",
    note: "2025 home revenue divided by kWh sold, for utilities that sell both power and delivery. It is not a rate offer",
  },
  outages: {
    name: "Time without power",
    value: (p) => p.reliability[0]?.[1] ?? null,
    scale: tallest / 1500,
    text: (v) => amount(v / 60, 1) + " hours without power per customer",
    note: "average time without power per customer in 2025, storms included. Utilities use two reporting standards. Columns stop at 31 hours",
  },
  solar: {
    name: "Customer solar",
    value: (p) => sum(p.programs.map((x) => x.solarMW)),
    scale: tallest / 9000,
    text: (v) => amount(v, 1) + " MW of customer solar",
    note: "customer solar capacity on net metering in 2025",
  },
} satisfies Record<string, Measure>;
export type MeasureId = keyof typeof measures;

export function utilityColumns(
  data: Directory,
  keys: string[],
  measure: MeasureId = "energy",
  areas?: Shapes,
): Column[] {
  const { value, scale } = measures[measure];
  return keys.flatMap((ref) => {
    const p = data.profiles[ref],
      v = value(p),
      at = v ? middle(data, p, areas?.[ref]) : null;
    if (!v || !at) return [];
    const pixels = Math.min(150, v * scale);
    return {
      ref,
      lng: at[0],
      lat: at[1],
      pixels: Math.max(1, pixels),
      width: 1.1 + Math.min(2.8, Math.sqrt(pixels) * 0.26),
      color: owner(p.type).color,
    };
  });
}

/** Alaska and Hawaii, which lie west of the rest. The Aleutians pass 180°. */
export const beyond = (lng: number) => lng < -129 || lng > 0;
/** Their plants are far smaller, so their columns are drawn taller. */
export const taller = 8;

export function plantColumns(
  plants: Feature[],
  color: (region: string) => string,
  options: {
    visible: string[];
    solar?: boolean;
    owned?: Set<string>;
    /** Estimated output, drawn in place of nameplate. */
    output?: Map<string, Estimate>;
  },
): Column[] {
  const { visible, solar, owned, output } = options;
  return plants.flatMap((f) => {
    const p = f.properties!;
    const mine = owned?.has(String(p.ref));
    const mw = (solar ? p.solarMW : p.mw) ?? 0;
    if (f.geometry.type !== "Point" || !(mw > 0)) return [];
    if (!mine && !visible.includes(p.region)) return [];
    const scale = perMW * (beyond(f.geometry.coordinates[0]) ? taller : 1);
    const pixels = mw * scale;
    const made = output?.get(String(p.ref));
    if (output && !made) return [];
    return {
      ref: String(p.ref),
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      // Width keeps showing size while the height shows output.
      pixels: Math.max(0.6, made ? made.mw * scale : pixels),
      width: (mine ? 1.5 : 0.8) + Math.sqrt(pixels) * 0.17,
      color: owned
        ? mine
          ? "#ffbc4c"
          : "#5d7672"
        : made
          ? kinds[made.kind].color
          : color(p.region),
    };
  });
}
