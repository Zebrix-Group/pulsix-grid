import type { Feature } from "geojson";

export type Point3 = [number, number, number];
export type Form = "lattice" | "steel" | "hframe" | "wood" | "gantry";
export type Spec = {
  height: number;
  arm: number;
  form: Form;
  /** Conductor attachments as [offset across the line, height] shares. */
  wires: [number, number][];
};
export type Tower = {
  lng: number;
  lat: number;
  kv: number;
  bearing: number;
  distance: number;
  /** Closely spaced points are equipment inside a yard, not line structures. */
  yard: boolean;
  /** Shape code from scenery.py. 0 when nobody has recorded one. */
  code: number;
};

const both = (offset: number, height: number): [number, number][] => [
  [-offset, height],
  [offset, height],
];
// Typical sizes in metres for the voltage class. Not surveyed.
const classes: [number, Spec][] = [
  [
    345,
    {
      height: 44,
      arm: 10,
      form: "lattice",
      wires: [...both(0.72, 0.62), ...both(1, 0.76), ...both(0.72, 0.9)],
    },
  ],
  [
    200,
    {
      height: 36,
      arm: 8,
      form: "lattice",
      wires: [...both(0.72, 0.62), ...both(1, 0.76), ...both(0.72, 0.9)],
    },
  ],
  [
    100,
    {
      height: 26,
      arm: 3.4,
      form: "steel",
      wires: [
        [-1, 0.72],
        [1, 0.82],
        [-1, 0.92],
      ],
    },
  ],
  [
    0,
    {
      height: 17,
      arm: 2.2,
      form: "steel",
      wires: [
        [-1, 0.94],
        [0, 1],
        [1, 0.94],
      ],
    },
  ],
];
export function spec(kv: number | null | undefined) {
  return classes.find(([min]) => (kv ?? 0) >= min)![1];
}

const coded: Record<number, Form> = {
  1: "lattice",
  2: "steel",
  3: "hframe",
  4: "wood",
  5: "gantry",
};
const flat: Spec["wires"] = [
  [-1, 0.9],
  [0, 0.9],
  [1, 0.9],
];
const built = new Map<string, Spec>();
/** Mapped shape at a typical size for the voltage. */
export function support(kv: number, code: number): Spec {
  const base = spec(kv);
  // An untagged pole is wood at low voltage and steel above it.
  const form = code === 6 ? (kv >= 100 ? "steel" : "wood") : coded[code];
  if (!form || form === base.form) return base;
  const key = form + base.height;
  const known = built.get(key);
  if (known) return known;
  const large = kv >= 200;
  const made: Spec = {
    lattice: {
      ...spec(230),
      height: large ? base.height : 28,
      arm: large ? base.arm : 5,
    },
    steel: {
      ...spec(138),
      height: Math.max(17, base.height * 0.9),
      arm: large ? 5.5 : spec(kv).arm,
    },
    hframe: {
      height: large ? 27 : 20,
      arm: large ? 7.5 : 4.6,
      wires: flat,
    },
    wood: { ...spec(0), height: large ? 24 : kv >= 100 ? 21 : 15 },
    gantry: { height: large ? 22 : 14, arm: large ? 9 : 5, wires: flat },
  }[form] as Spec;
  made.form = form;
  built.set(key, made);
  return made;
}
/** Insulator length in metres. */
export const drop = (s: Spec) =>
  s.form === "wood" ? 0.5 : s.height > 30 ? 3.4 : 1.6;
/** Attachment points for a circuit count, so unlike supports can connect. */
export function attach({ wires }: Spec, count: number) {
  if (wires.length === count) return wires;
  // One circuit uses one side of a double-circuit tower.
  if (count === 3) return wires.filter(([side]) => side > 0);
  return wires.flatMap((w) => [w, w]);
}

const cell = 0.1;
const key = (x: number, y: number) =>
  Math.floor(x / cell) * 10000 + Math.floor(y / cell);

/** Which lines have a vertex in each 0.1° cell. */
export function index(lines: Feature[]) {
  const cells = new Map<number, number[]>();
  lines.forEach((f, i) => {
    if (f.geometry.type !== "LineString") return;
    for (const [x, y] of f.geometry.coordinates) {
      const k = key(x, y);
      const list = cells.get(k);
      if (!list) cells.set(k, [i]);
      else if (list.at(-1) !== i) list.push(i);
    }
  });
  return cells;
}

const metres = (lat: number) =>
  [111320 * Math.cos((lat * Math.PI) / 180), 111320] as const;

export function near(
  cells: Map<number, number[]>,
  lines: Feature[],
  [lng, lat]: [number, number],
  radius: number,
) {
  const [mx, my] = metres(lat);
  const found = new Set<number>();
  for (let x = lng - radius / mx; ; x += cell) {
    x = Math.min(x, lng + radius / mx);
    for (let y = lat - radius / my; ; y += cell) {
      y = Math.min(y, lat + radius / my);
      for (const i of cells.get(key(x, y)) ?? []) found.add(i);
      if (y >= lat + radius / my) break;
    }
    if (x >= lng + radius / mx) break;
  }
  return [...found]
    .filter((i) => lines[i].geometry.type === "LineString")
    .sort((a, b) => a - b);
}

/** One structure per mapped vertex. A shared vertex keeps the highest voltage. */
export function towers(
  lines: Feature[],
  ids: number[],
  [lng, lat]: [number, number],
  radius: number,
  limit: number,
  code: (line: number, vertex: number) => number = () => 0,
) {
  const [mx, my] = metres(lat);
  const placed = new Map<string, Tower>();
  for (const i of ids) {
    const f = lines[i];
    if (f.geometry.type !== "LineString") continue;
    const path = f.geometry.coordinates;
    const kv = f.properties?.kv ?? 0;
    const span = (n: number) =>
      n < 1 || n >= path.length
        ? 0
        : Math.hypot(
            (path[n][0] - path[n - 1][0]) * mx,
            (path[n][1] - path[n - 1][1]) * my,
          );
    path.forEach(([x, y], n) => {
      const distance = Math.hypot((x - lng) * mx, (y - lat) * my);
      if (distance > radius) return;
      const id = x + "," + y;
      if ((placed.get(id)?.kv ?? -1) >= kv) return;
      const a = path[Math.max(0, n - 1)],
        b = path[Math.min(path.length - 1, n + 1)];
      placed.set(id, {
        lng: x,
        lat: y,
        kv,
        distance,
        code: code(i, n),
        yard: Math.max(span(n), span(n + 1)) < 45,
        bearing: Math.atan2((b[0] - a[0]) * mx, (b[1] - a[1]) * my),
      });
    });
  }
  return [...placed.values()]
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

/** Parabolic wire between two supports with the given midspan sag. */
export function span(a: Point3, b: Point3, sag: number, steps: number) {
  return Array.from({ length: steps + 1 }, (_, i): Point3 => {
    const t = i / steps;
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t - 4 * sag * t * (1 - t),
    ];
  });
}
