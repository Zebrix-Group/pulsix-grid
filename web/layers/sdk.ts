/** Local layers are data only. All coordinates are WGS84 longitude, latitude. */
export type Position = [longitude: number, latitude: number];
export type Geometry =
  | { type: "Point"; coordinates: Position }
  | { type: "LineString"; coordinates: Position[] }
  | { type: "Polygon"; coordinates: Position[][] };
export type LayerPoint = {
  id: string;
  label: string;
  coordinates: Position;
  value: number;
};
export type LayerFeature = Omit<LayerPoint, "coordinates"> & {
  geometry: Geometry;
};
export type Metadata = {
  id: string;
  title: string;
  color: string;
  unit: string;
  source: string;
  license: string;
  observation: "measured" | "estimated" | "inferred" | "simulated";
  freshForMinutes: number;
};
export type PointLayer = Metadata & {
  layerVersion: 1;
  asOf: string;
  points: LayerPoint[];
};
export type FeatureLayer = Metadata & {
  layerVersion: 2;
  asOf: string;
  features: LayerFeature[];
};
export type Layer = PointLayer | FeatureLayer;

export function featuresOf(layer: Layer): LayerFeature[] {
  if (layer.layerVersion === 2) return layer.features;
  return layer.points.map(({ coordinates, ...item }) => ({
    ...item,
    geometry: { type: "Point", coordinates },
  }));
}

export function shape(layer: Layer) {
  return layer.layerVersion === 1 ? "Point" : layer.features[0]?.geometry.type;
}

export const maxLayerBytes = 2 * 1024 * 1024;
export const maxLayers = 12;
export type Entry = {
  layer: Layer;
  enabled: boolean;
  local: boolean;
  status?: "waiting" | "current" | "unavailable" | "delayed";
};

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function fields(
  value: unknown,
  keys: string[],
): asserts value is Record<string, unknown> {
  check(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).length === keys.length &&
      keys.every((k) => Object.hasOwn(value, k)),
    "Use only the required layer, feature and geometry fields.",
  );
}
function label(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= max &&
    !!value.trim() &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}
function validId(id: unknown): id is string {
  return typeof id === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(id);
}

function position(c: unknown): c is Position {
  return (
    Array.isArray(c) &&
    c.length === 2 &&
    c.every(Number.isFinite) &&
    Math.abs(c[0]) <= 180 &&
    Math.abs(c[1]) <= 85
  );
}
function path(c: unknown, ring: boolean): number {
  check(
    Array.isArray(c) &&
      c.length >= (ring ? 4 : 2) &&
      c.length <= 20000 &&
      c.every(position),
    "Invalid path length or coordinates.",
  );
  let area = 0;
  const [x, y] = c[0];
  for (let i = 1; i < c.length; i++) {
    const [a, b] = c[i - 1],
      [d, e] = c[i];
    check(a !== d || b !== e, "Remove consecutive duplicate vertices.");
    check(Math.abs(d - a) <= 180, "Split paths at the antimeridian.");
    area += (a - x) * (e - y) - (b - y) * (d - x);
  }
  if (ring) {
    check(
      c[c.length - 1][0] === x && c[c.length - 1][1] === y,
      "Close every polygon ring.",
    );
    check(area !== 0, "Polygon rings must enclose an area.");
  }
  return c.length;
}
function geometry(g: unknown): number {
  fields(g, ["type", "coordinates"]);
  const c = g.coordinates;
  switch (g.type) {
    case "Point":
      check(position(c), "Invalid point coordinates.");
      return 1;
    case "LineString":
      return path(c, false);
    case "Polygon":
      check(
        Array.isArray(c) && c.length > 0 && c.length <= 64,
        "Supply an exterior ring and at most 63 holes.",
      );
      return c.reduce((n, r) => n + path(r, true), 0);
    default:
      throw Error("Use Point, LineString or Polygon geometry.");
  }
}

const metadataKeys = [
  "id",
  "title",
  "color",
  "unit",
  "source",
  "license",
  "observation",
  "freshForMinutes",
];
export function validateMetadata(input: Record<string, unknown>) {
  check(
    validId(input.id),
    "Use a lowercase layer ID with letters, digits or hyphens.",
  );
  check(
    label(input.title, 64) &&
      label(input.unit, 20) &&
      label(input.source, 180) &&
      label(input.license, 100),
    "Provide a title, unit, source and license.",
  );
  check(
    typeof input.color === "string" && /^#[0-9a-f]{6}$/i.test(input.color),
    "Choose a six-digit hex color.",
  );
  check(
    ["measured", "estimated", "inferred", "simulated"].some(
      (k) => input.observation === k,
    ),
    "Choose a supported observation type.",
  );
  check(
    typeof input.freshForMinutes === "number" &&
      Number.isInteger(input.freshForMinutes) &&
      input.freshForMinutes >= 1 &&
      input.freshForMinutes <= 525600,
    "Set a freshness window of 1–525600 minutes.",
  );
}

/** Validate an untrusted local JSON document without echoing field values. */
export function parseLayer(input: unknown): Layer {
  check(
    input &&
      typeof input === "object" &&
      "layerVersion" in input &&
      (input.layerVersion === 1 || input.layerVersion === 2),
    "Unsupported layer version. Use 1 or 2.",
  );
  const legacy = input.layerVersion === 1;
  const key = legacy ? "points" : "features";
  fields(input, [...metadataKeys, "layerVersion", "asOf", key]);
  validateMetadata(input);
  const record: Record<string, unknown> = input;
  const stamp = record.asOf;
  check(
    typeof stamp === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(stamp) &&
      Number.isFinite(Date.parse(stamp)) &&
      new Date(stamp).toISOString() === stamp.replace("Z", ".000Z"),
    "Provide a valid UTC timestamp with seconds, ending in Z.",
  );
  const items = record[key];
  check(
    Array.isArray(items) && items.length > 0 && items.length <= 5000,
    "Include 1–5,000 features.",
  );
  const ids = new Set<string>();
  let vertices = 0,
    kind: unknown;
  for (const [index, p] of items.entries()) {
    fields(p, ["id", "label", "value", legacy ? "coordinates" : "geometry"]);
    check(
      validId(p.id) &&
        !ids.has(p.id) &&
        label(p.label, 100) &&
        Number.isFinite(p.value),
      `Check feature ${index + 1} for a unique ID, label and numeric value.`,
    );
    if (legacy)
      check(position(p.coordinates), "Check point longitude and latitude.");
    else {
      vertices += geometry(p.geometry);
      check(vertices <= 50000, "Limit each layer to 50,000 vertices.");
      const type = (p.geometry as Geometry).type;
      kind ??= type;
      check(type === kind, "Use one geometry type per layer.");
    }
    ids.add(p.id);
  }
  return input as Layer;
}

export function registerLayer(
  entries: Entry[],
  input: unknown,
  local = true,
): Entry[] {
  const layer = parseLayer(input);
  check(
    !entries.some((e) => e.layer.id === layer.id),
    "This layer ID is already registered.",
  );
  check(
    entries.length < maxLayers,
    "Remove a local layer before adding another.",
  );
  return [...entries, { layer, local, enabled: local }];
}

export function freshness(layer: Layer, now: number) {
  const elapsed = now - Date.parse(layer.asOf);
  if (elapsed < 0) return "Future timestamp";
  if (elapsed > layer.freshForMinutes * 60000) return "Stale snapshot";
  return "Within freshness window";
}
