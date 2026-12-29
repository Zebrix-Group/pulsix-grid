import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  LatheGeometry,
  Quaternion,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kind } from "./plants.ts";
import type { Point3, Spec } from "./structures.ts";

// Scene axes are metres east (x), north (y) and up (z).
const up = new Vector3(0, 0, 1);
function member(a: Point3, b: Point3, width: number) {
  const from = new Vector3(...a),
    line = new Vector3(...b).sub(from);
  const g = new BoxGeometry(width, width, line.length());
  g.applyQuaternion(
    new Quaternion().setFromUnitVectors(up, line.clone().normalize()),
  );
  g.translate(...from.addScaledVector(line, 0.5).toArray());
  return g;
}
const upright = (g: BufferGeometry, height: number) =>
  g.rotateX(Math.PI / 2).translate(0, 0, height / 2);

/** A generic structure for a voltage class. The line runs along y. */
export function tower(s: Spec) {
  const h = s.height;
  const arms = [...new Set(s.wires.map(([, z]) => z))];
  if (!s.lattice)
    return mergeGeometries([
      upright(new CylinderGeometry(0.22, 0.5, h, 7).toNonIndexed(), h),
      ...arms.map((z) =>
        member([-s.arm, 0, z * h], [s.arm, 0, z * h], 0.3).toNonIndexed(),
      ),
    ]);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const levels = [0, 0.2, 0.38, 0.52, 0.62, 0.76, 0.9, 1];
  const half = (z: number) =>
    z >= 1 ? 0.2 : z > 0.55 ? 1.25 : 4.6 - (4.6 - 1.25) * (z / 0.55);
  const at = (corner: number, z: number): Point3 => [
    corners[corner % 4][0] * half(z),
    corners[corner % 4][1] * half(z),
    z * h,
  ];
  const parts: BufferGeometry[] = [];
  for (let i = 1; i < levels.length; i++)
    for (let c = 0; c < 4; c++) {
      parts.push(member(at(c, levels[i - 1]), at(c, levels[i]), 0.34));
      if (i < levels.length - 1) {
        parts.push(member(at(c, levels[i - 1]), at(c + 1, levels[i]), 0.18));
        parts.push(member(at(c + 1, levels[i - 1]), at(c, levels[i]), 0.18));
      }
    }
  for (const z of arms) {
    const reach = s.arm * s.wires.find((w) => w[1] === z)![0];
    for (const side of [-1, 1]) {
      const tip: Point3 = [Math.abs(reach) * side, 0, z * h];
      for (const y of [-1.2, 1.2])
        parts.push(member([side * 1.2, y, z * h], tip, 0.2));
      parts.push(member([side * 1.2, 0, z * h + 2.6], tip, 0.2));
    }
  }
  return mergeGeometries(parts.map((p) => p.toNonIndexed()));
}

/** Unit column or beam with brightness baked in along its height. */
export function shaft(
  sides: number,
  bottom: number,
  top: number,
  open = false,
) {
  const g = new CylinderGeometry(1, 1, 1, sides, 1, open).toNonIndexed();
  upright(g, 1);
  g.computeVertexNormals();
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal");
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const side = open ? 1 : 0.78 + 0.22 * n.getX(i) + 0.2 * n.getZ(i);
    const v = (p.getZ(i) > 0.5 ? top : bottom) * side;
    colors.fill(v, i * 3, i * 3 + 3);
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  return g;
}

function rotor() {
  const blades = [0, 1, 2].map((i) =>
    new ConeGeometry(1.7, 58, 4)
      .scale(1, 1, 0.3)
      .translate(0, 30, 0)
      .rotateZ((i * Math.PI * 2) / 3)
      .toNonIndexed(),
  );
  const hub = new SphereGeometry(2.6, 8, 6).toNonIndexed();
  // Spin about y, so the disc faces north or south.
  return mergeGeometries([...blades, hub]).rotateX(Math.PI / 2);
}
function cooling() {
  const profile = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    return new Vector2(0.62 + 0.38 * ((t - 0.75) / 0.75) ** 2, t);
  });
  return new LatheGeometry(profile, 28).rotateX(Math.PI / 2);
}

export const parts = {
  mast: {
    make: () => upright(new CylinderGeometry(1.5, 2.6, 90, 10), 90),
    color: "#e8f0ee",
  },
  rotor: { make: rotor, color: "#f6fbfa" },
  panel: { make: () => new BoxGeometry(4.4, 1, 0.25), color: "#2e5f9e" },
  box: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#9fb0ab",
  },
  container: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#c9b7ee",
  },
  pad: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#53635d",
  },
  stack: {
    make: () => upright(new CylinderGeometry(0.75, 1, 1, 14), 1),
    color: "#d8cfc7",
  },
  cooling: { make: cooling, color: "#dfe6e2" },
  dome: {
    make: () =>
      mergeGeometries([
        upright(new CylinderGeometry(1, 1, 1, 24), 1).toNonIndexed(),
        new SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2)
          .rotateX(Math.PI / 2)
          .translate(0, 0, 1)
          .toNonIndexed(),
      ]),
    color: "#cfd9d5",
  },
};
export type Part = keyof typeof parts;
/** Part, position in metres from the site, then scale. */
export type Placed = { part: Part; at: Point3; size: Point3 };

/** Rows centred on the site, nearest the middle first. */
function rows(count: number, dx: number, dy: number, across: number) {
  return Array.from({ length: count }, (_, i): [number, number] => [
    ((i % across) - (across - 1) / 2) * dx,
    (Math.floor(i / across) - (Math.ceil(count / across) - 1) / 2) * dy,
  ]);
}
const count = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, Math.round(n)));

/** Illustrative arrangement for a technology. It is not a site plan. */
export function arrange(kind: Kind, mw: number): Placed[] {
  const put = (part: Part, at: Point3, size: Point3 = [1, 1, 1]): Placed => ({
    part,
    at,
    size,
  });
  switch (kind) {
    case "wind": {
      const n = count(mw / 8, 1, 40);
      return rows(n, 420, 520, Math.ceil(Math.sqrt(n * 1.6))).flatMap(
        ([x, y], i): Placed[] => {
          const a = x + ((i * 97) % 130) - 65,
            b = y + ((i * 61) % 170) - 85;
          return [put("mast", [a, b, 0]), put("rotor", [a, b - 4, 90])];
        },
      );
    }
    case "solar": {
      const n = count(mw * 2, 12, 700);
      return rows(n, 11, 64, count(Math.sqrt(n * 5), 6, 60)).map(([x, y]) =>
        put("panel", [x, y, 3], [1, 58, 1]),
      );
    }
    case "battery": {
      const n = count(mw / 2.5, 4, 120);
      return rows(n, 7, 18, count(Math.sqrt(n * 2.4), 2, 18)).map(([x, y]) =>
        put("container", [x, y, 0], [3, 13, 3.2]),
      );
    }
    case "nuclear":
      return [-1, 1].flatMap((s) => [
        put("dome", [s * 75, 20, 0], [22, 22, 30]),
        put("box", [s * 75, -70, 0], [95, 60, 30]),
      ]);
    case "coal":
      return [
        put("box", [0, 0, 0], [130, 60, 62]),
        put("box", [0, -65, 0], [130, 46, 28]),
        put("stack", [-40, 70, 0], [7, 7, 150]),
        put("stack", [40, 70, 0], [7, 7, 150]),
        put("cooling", [170, 0, 0], [42, 42, 95]),
      ];
    case "gas": {
      const n = count(mw / 180, 1, 6);
      return rows(n, 55, 1, n).flatMap(([x]) => [
        put("box", [x, 0, 0], [30, 62, 22]),
        put("box", [x, -52, 0], [18, 30, 12]),
        put("stack", [x, 42, 0], [3.4, 3.4, 48]),
      ]);
    }
    case "hydro":
      return [
        put("box", [0, 0, 0], [240, 16, 34]),
        put("box", [40, -26, 0], [90, 30, 20]),
      ];
    default:
      return [
        put("box", [0, 0, 0], [46, 34, 16]),
        put("stack", [30, 20, 0], [2.4, 2.4, 28]),
      ];
  }
}

/** Illustrative yard. The mapped point is only the substation's centre. */
export function yard(kv: number | null | undefined): Placed[] {
  const s = (kv ?? 0) >= 345 ? 1.8 : (kv ?? 0) >= 115 ? 1.15 : 0.7;
  const box = (x: number, y: number, z: number, size: Point3): Placed => ({
    part: "box",
    at: [x * s, y * s, z * s],
    size: size.map((v) => v * s) as Point3,
  });
  return [
    { part: "pad", at: [0, 0, -4], size: [76 * s, 56 * s, 4.6] },
    ...[-22, 0, 22].flatMap((x) => [
      box(x, -14, 0.6, [8, 6, 6]),
      box(x - 8, 14, 0, [0.7, 0.7, 14]),
      box(x + 8, 14, 0, [0.7, 0.7, 14]),
      box(x, 14, 13.4, [16.7, 0.7, 0.8]),
    ]),
    box(0, 2, 8, [62, 0.4, 0.4]),
    box(0, 5, 8, [62, 0.4, 0.4]),
  ];
}
