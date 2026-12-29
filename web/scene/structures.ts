import type { Feature } from "geojson";

export type Point3 = [number, number, number];
export type Spec = {
  height: number;
  arm: number;
  lattice: boolean;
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
      lattice: true,
      wires: [...both(0.72, 0.62), ...both(1, 0.76), ...both(0.72, 0.9)],
    },
  ],
  [
    200,
    {
      height: 36,
      arm: 8,
      lattice: true,
      wires: [...both(0.72, 0.62), ...both(1, 0.76), ...both(0.72, 0.9)],
    },
  ],
  [
    100,
    {
      height: 26,
      arm: 3.4,
      lattice: false,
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
      lattice: false,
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
