import validateTwin from "./twinValidator.mjs";
import { profile, regional } from "./region.ts";
import type { Feature, MultiPolygon } from "geojson";
export type Pair<T> = [number, T];
export type Prices = {
  rt: Pair<Record<string, number>>[];
  da: Pair<Record<string, number>>[];
};
type Feed<T> = { updated?: number; series?: T; error?: boolean };
export type Feeds = {
  prices?: Feed<Prices>;
  demand?: Feed<Pair<number>[]>;
  netGeneration?: Feed<Pair<number>[]>;
  interchange?: Feed<Pair<number>[]>;
  reserves?: Feed<Pair<number>[]>;
  storage?: Feed<Pair<number>[]>;
  fuel?: Feed<Pair<number[]>[]>;
};
export type Grid = {
  roadChunks?: string[];
  osm: string;
  eia: string;
  counts: Record<string, number>;
  layers: Record<string, Feature[]>;
};
export const zones = regional
  ? Object.keys(profile.anchors)
  : ["North", "Houston", "South", "West", "Aen", "Cps", "Lcra", "Raybn"];
export function sample<T>(
  rows: Pair<T>[] | undefined,
  at: number,
  maxAge: number,
) {
  const point = rows?.findLast(([t]) => t <= at);
  return point && at - point[0] <= maxAge ? point[1] : null;
}
export function priceAt(series: Prices | undefined, end: number, key: string) {
  const rt = sample(series?.rt, end, 0)?.[key] ?? null;
  // Market timestamps are interval ends. Epoch hours handle both fall-back hours.
  const da =
    sample(series?.da, Math.ceil(end / 3600000) * 3600000, 0)?.[key] ?? null;
  return [rt, da] as const;
}
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: profile.timezone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZoneName: "short",
});
const date = new Intl.DateTimeFormat("en-US", {
  timeZone: profile.timezone,
  day: "numeric",
  month: "short",
});
export function ct(t?: number, day = false) {
  return t
    ? (day ? date.format(t) + " · " : "") +
        fmt.format(t).replace("GMT-5", "EST")
    : "—";
}
export const display = (n?: number | null) =>
  n == null ? "—" : Math.round(n).toLocaleString("en-US");
export const label = (z: string) =>
  z.length <= 3 || ["Lcra", "Raybn"].includes(z) ? z.toUpperCase() : z;
export type Twin = {
  key: string;
  name: string;
  origin: [number, number];
  geometry: MultiPolygon;
  heights: number[];
  parcels: number[][][];
  trees: number[][];
  lanes: Record<string, number[]>;
};
const scale = (Math.PI * 6371008.8) / 180;
export class TwinFormatError extends Error {}

export function parseTwin(input: unknown): Twin {
  // Unversioned campus exports and provider envelopes predate the standard.
  if (input && typeof input === "object" && "twinVersion" in input) {
    if (input.twinVersion !== 1)
      throw new TwinFormatError(
        "Unsupported twin version. Choose a v1 or unversioned scene.",
      );
    if (!validateTwin(input))
      throw new TwinFormatError(
        "Invalid v1 scene. Check the site geometry, fields and simulation lanes.",
      );
  }
  const doc = input as {
    site: {
      name: string;
      key: string;
      origin: { latitude: number; longitude: number };
      parcels?: number[][][];
      trees?: number[][];
      footprints: { ring: number[][]; height: number }[];
    };
    replay?: { lanes: Record<string, { kw: number[] }> };
  };
  const { site } = doc;
  const { latitude: y, longitude: x } = site.origin;
  if (
    typeof site.name !== "string" ||
    !site.name.trim() ||
    typeof site.key !== "string" ||
    !site.key ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    Math.abs(x) > 180 ||
    Math.abs(y) > 85 ||
    !site.footprints?.length ||
    site.footprints.length > 2000
  )
    throw Error("Invalid twin site");
  const toWorld = ([a, b]: number[]) => {
    if (
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      Math.abs(a) > 50000 ||
      Math.abs(b) > 50000
    )
      throw Error("Invalid footprint");
    return [x + a / (scale * Math.cos((y * Math.PI) / 180)), y + b / scale];
  };
  const parcels = (site.parcels ?? []).map((r) => {
    if (r.length < 3) throw Error("Invalid parcel");
    return [...r, r[0]].map(toWorld);
  });
  const trees = (site.trees ?? []).map((p) => [
    ...toWorld(p),
    Number.isFinite(p[2]) ? Math.min(15, Math.max(1, p[2])) : 2,
  ]);
  const heights: number[] = [];
  const coordinates = site.footprints.map(({ ring, height }) => {
    if (
      !Number.isFinite(height) ||
      height <= 0 ||
      height > 1500 ||
      ring.length < 3
    )
      throw Error("Invalid building dimensions");
    heights.push(height);
    const path = ring.map(toWorld);
    return [[...path, path[0]]];
  });
  const lanes = Object.fromEntries(
    Object.entries(doc.replay?.lanes ?? {}).map(([name, data]) => {
      if (
        !/^[a-zA-Z0-9_-]{1,64}$/.test(name) ||
        !Array.isArray(data.kw) ||
        !data.kw.length ||
        !data.kw.every(Number.isFinite)
      )
        throw Error("Invalid modeled kW series");
      return [name, data.kw];
    }),
  );
  return {
    name: site.name,
    key: site.key,
    origin: [x, y],
    parcels,
    trees,
    heights,
    geometry: { type: "MultiPolygon", coordinates },
    lanes,
  };
}
// Emit context in the original campus east/north metres. The private stage remains on disk.
export function usd(t: Twin, lane: string, grid: Grid) {
  if (lane && !/^[a-zA-Z0-9_-]+$/.test(lane)) throw Error("Invalid lane");
  const [lon, lat] = t.origin;
  const project = ([x, y]: number[]) => [
    (x - lon) * scale * Math.cos((lat * Math.PI) / 180),
    (y - lat) * scale,
  ];
  const point = ([x, y]: number[]) =>
    "(" + x.toFixed(2) + ", " + y.toFixed(2) + ", 0.2)";
  const counts: number[] = [],
    vertices: string[] = [],
    sites: string[] = [];
  for (const line of grid.layers.lines) {
    if (line.geometry.type !== "LineString") continue;
    let segment: string[] = [];
    const flush = () => {
      if (segment.length > 1) {
        counts.push(segment.length);
        vertices.push(...segment);
      }
      segment = [];
    };
    for (const pos of line.geometry.coordinates) {
      const p = project(pos);
      if (Math.hypot(...p) <= 5000) segment.push(point(p));
      else flush();
    }
    flush();
  }
  for (const f of grid.layers.stations) {
    if (f.geometry.type !== "Point") continue;
    const p = project(f.geometry.coordinates);
    if (Math.hypot(...p) < 5000) sites.push(point(p));
  }
  const ref = lane ? "twin-" + lane + ".usda" : "site.usda";
  return [
    "#usda 1.0",
    "(",
    '    defaultPrim = "Campus"',
    ...(lane
      ? [
          "    startTimeCode = 0",
          "    endTimeCode = " + (t.lanes[lane].length - 1),
          "    timeCodesPerSecond = 24",
        ]
      : []),
    "    metersPerUnit = 1",
    '    upAxis = "Z"',
    "    subLayers = [@./" + ref + "@]",
    ")",
    'def Xform "GridContext"',
    "{",
    '    custom string credit = "OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright"',
    "    custom double originLongitude = " + lon,
    "    custom double originLatitude = " + lat,
    '    def BasisCurves "MappedLines"',
    "    {",
    '        uniform token type = "linear"',
    '        uniform token wrap = "nonperiodic"',
    "        int[] curveVertexCounts = [" + counts.join(",") + "]",
    "        point3f[] points = [" + vertices.join(",") + "]",
    '        float[] widths = [2] (interpolation = "constant")',
    "        color3f[] primvars:displayColor = [(0.05,1,0.35)]",
    "    }",
    '    def Points "MappedSubstations"',
    "    {",
    "        point3f[] points = [" + sites.join(",") + "]",
    '        float[] widths = [18] (interpolation = "constant")',
    "    }",
    "}",
    "",
  ].join("\n");
}
