/** v1 is a snapshot of WGS84 points. No remote code, URLs or map callbacks. */
export type LayerPoint = {
  id: string;
  label: string;
  coordinates: [longitude: number, latitude: number];
  value: number;
};
export type PointLayer = {
  layerVersion: 1;
  id: string;
  title: string;
  color: string;
  unit: string;
  source: string;
  license: string;
  observation: "measured" | "estimated" | "inferred" | "simulated";
  asOf: string;
  freshForMinutes: number;
  points: LayerPoint[];
};

export const maxLayerBytes = 2 * 1024 * 1024;
export const maxLayers = 12;
export type Entry = { layer: PointLayer; enabled: boolean; local: boolean };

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
    "Use only the required v1 layer and point fields.",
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

/** Validate an untrusted local JSON document. Error text never includes field values. */
export function parseLayer(input: unknown): PointLayer {
  fields(input, [
    "layerVersion",
    "id",
    "title",
    "color",
    "unit",
    "source",
    "license",
    "observation",
    "asOf",
    "freshForMinutes",
    "points",
  ]);
  check(
    input.layerVersion === 1,
    "Unsupported layer version. Use layerVersion 1.",
  );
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
  const stamp = input.asOf;
  check(
    typeof stamp === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(stamp) &&
      Number.isFinite(Date.parse(stamp)) &&
      new Date(stamp).toISOString() === stamp.replace("Z", ".000Z"),
    "Provide a valid UTC timestamp with seconds, ending in Z.",
  );
  check(
    typeof input.freshForMinutes === "number" &&
      Number.isInteger(input.freshForMinutes) &&
      input.freshForMinutes >= 1 &&
      input.freshForMinutes <= 525600,
    "Set a freshness window of 1–525600 minutes.",
  );
  check(
    Array.isArray(input.points) &&
      input.points.length > 0 &&
      input.points.length <= 5000,
    "Include 1–5,000 points.",
  );
  const ids = new Set<string>();
  for (const [index, p] of input.points.entries()) {
    fields(p, ["id", "label", "coordinates", "value"]);
    const c = p.coordinates;
    check(
      validId(p.id) &&
        !ids.has(p.id) &&
        label(p.label, 100) &&
        Number.isFinite(p.value) &&
        Array.isArray(c) &&
        c.length === 2 &&
        c.every(Number.isFinite) &&
        Math.abs(c[0]) <= 180 &&
        Math.abs(c[1]) <= 85,
      `Check point ${index + 1} for a unique ID, label, numeric value and longitude/latitude.`,
    );
    ids.add(p.id);
  }
  return input as PointLayer;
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

export function freshness(layer: PointLayer, now: number) {
  const elapsed = now - Date.parse(layer.asOf);
  if (elapsed < 0) return "Future timestamp";
  if (elapsed > layer.freshForMinutes * 60000) return "Stale snapshot";
  return "Within freshness window";
}
