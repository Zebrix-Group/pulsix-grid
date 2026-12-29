import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  LatheGeometry,
  Quaternion,
  ShapeUtils,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kind } from "./plants.ts";
import { drop, type Point3, type Spec } from "./structures.ts";

// Scene axes are metres east (x), north (y) and up (z).
const along = new Vector3(0, 1, 0);
/** An open three-sided bar. Towers need hundreds, so each has six triangles. */
function member(a: Point3, b: Point3, width: number) {
  const from = new Vector3(...a),
    line = new Vector3(...b).sub(from);
  const g = new CylinderGeometry(
    width * 0.6,
    width * 0.6,
    line.length(),
    3,
    1,
    true,
  );
  g.applyQuaternion(
    new Quaternion().setFromUnitVectors(along, line.clone().normalize()),
  );
  g.translate(...from.addScaledVector(line, 0.5).toArray());
  return g;
}
const upright = (g: BufferGeometry, height: number) =>
  g.rotateX(Math.PI / 2).translate(0, 0, height / 2);

/** Bake one color into every vertex, then join. */
function tinted(parts: [BufferGeometry, string][]) {
  return mergeGeometries(
    parts.map(([part, color]) => {
      const g = part.index ? part.toNonIndexed() : part;
      g.deleteAttribute("uv");
      const c = new Color(color),
        n = g.getAttribute("position").count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
      return g.setAttribute("color", new BufferAttribute(colors, 3));
    }),
  );
}

const galvanised = "#aab4b5",
  weathered = "#8b7860",
  timber = "#6f573f",
  glass = "#4c5f63";
/**
 * A typical structure for a form and voltage. The line runs along y.
 * From afar the bracing and insulators are thinner than a pixel, so they go.
 */
export function tower(s: Spec, far = false) {
  const h = s.height;
  const parts: [BufferGeometry, string][] = [];
  const bar = (a: Point3, b: Point3, width: number, color: string) =>
    parts.push([member(a, b, width), color]);
  const hang = drop(s);
  for (const [side, z] of far ? [] : s.wires) {
    const x = side * s.arm;
    if (s.form === "wood")
      bar([x, 0, z * h - 0.1], [x, 0, z * h + 0.5], 0.16, glass);
    else bar([x, 0, z * h], [x, 0, z * h - hang], 0.3, glass);
  }
  const arms = [...new Set(s.wires.map(([, z]) => z))];
  if (s.form === "steel" || s.form === "wood") {
    const wood = s.form === "wood",
      color = wood ? timber : weathered;
    parts.push([
      upright(
        new CylinderGeometry(
          wood ? 0.13 : 0.26,
          wood ? 0.2 : 0.75,
          h,
          far ? 5 : 10,
        ),
        h,
      ),
      color,
    ]);
    if (wood) {
      const z = 0.94 * h;
      bar([-s.arm, 0.2, z], [s.arm, 0.2, z], 0.16, color);
      bar([-s.arm * 0.6, 0.2, z], [0, 0.2, z - 1.1], 0.07, color);
      bar([s.arm * 0.6, 0.2, z], [0, 0.2, z - 1.1], 0.07, color);
    } else
      // Arms rise toward the tip on the side that carries a wire.
      for (const [side, z] of s.wires)
        bar([0, 0, z * h - 0.9], [side * s.arm, 0, z * h], 0.3, color);
    return tinted(parts);
  }
  if (s.form === "hframe" || s.form === "gantry") {
    const gantry = s.form === "gantry",
      color = gantry ? galvanised : timber;
    const x = gantry ? s.arm * 1.25 : s.arm * 0.5,
      z = 0.9 * h,
      low = 0.45 * h,
      reach = gantry ? x : s.arm * 1.06;
    for (const side of [-1, 1])
      if (gantry) {
        for (const y of [-1, 1])
          bar([side * x, y * 1.6, 0], [side * x, y * 0.3, h], 0.28, color);
        for (let k = 0; k < (far ? 0 : 5); k++) {
          const at = (n: number): Point3 => [
            side * x,
            (n % 2 ? 1 : -1) * (1.6 - 1.3 * (n / 5)),
            (h * n) / 5,
          ];
          bar(at(k), at(k + 1), 0.14, color);
        }
      } else {
        parts.push([
          upright(new CylinderGeometry(0.16, 0.27, h, 8), h).translate(
            side * x,
            0,
            0,
          ),
          color,
        ]);
        bar([side * x, 0, z - 0.3], [-side * x, 0, low], 0.14, color);
      }
    for (const y of [-0.35, 0.35])
      bar([-reach, y, z], [reach, y, z], gantry ? 0.24 : 0.18, color);
    if (gantry)
      for (const y of [-0.35, 0.35])
        bar([-reach, y, z + 1.4], [reach, y, z + 1.4], 0.2, color);
    return tinted(parts);
  }
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const levels = far
    ? [0, 0.55, 0.9, 1]
    : [0, 0.2, 0.38, 0.52, 0.62, 0.76, 0.9, 1];
  const wide = h * 0.105,
    waist = h * 0.027;
  const half = (z: number) =>
    z >= 1 ? 0.2 : z > 0.55 ? waist : wide - (wide - waist) * (z / 0.55);
  const at = (corner: number, z: number): Point3 => [
    corners[corner % 4][0] * half(z),
    corners[corner % 4][1] * half(z),
    z * h,
  ];
  for (let i = 1; i < levels.length; i++)
    for (let c = 0; c < 4; c++) {
      bar(at(c, levels[i - 1]), at(c, levels[i]), 0.3, galvanised);
      if (!far && i < levels.length - 1) {
        bar(at(c, levels[i - 1]), at(c + 1, levels[i]), 0.14, galvanised);
        bar(at(c + 1, levels[i - 1]), at(c, levels[i]), 0.14, galvanised);
        bar(at(c, levels[i]), at(c + 1, levels[i]), 0.14, galvanised);
      }
    }
  for (const z of arms) {
    const reach = s.arm * Math.abs(s.wires.find((w) => w[1] === z)![0]);
    for (const side of [-1, 1]) {
      const tip: Point3 = [reach * side, 0, z * h];
      for (const y of [-waist, waist])
        bar([side * waist, y, z * h], tip, 0.18, galvanised);
      bar([side * waist, 0, z * h + 2.6], tip, 0.16, galvanised);
    }
  }
  return tinted(parts);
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

/** Three tapered, twisted blades for a rotor of radius 1 facing along y. */
function rotor() {
  // Share of the radius, then chord, thickness and twist.
  const stations = [
    [0.02, 0.034, 0.034, 0],
    [0.07, 0.04, 0.034, 0.3],
    [0.2, 0.072, 0.021, 0.24],
    [0.45, 0.05, 0.011, 0.11],
    [0.75, 0.032, 0.006, 0.04],
    [0.96, 0.017, 0.003, 0],
    [1, 0.004, 0.001, 0],
  ];
  const sides = 8,
    vertices: number[] = [],
    faces: number[] = [];
  stations.forEach(([r, chord, thick, twist], n) => {
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      // The leading edge sits nearer the blade axis than the trailing edge.
      const x = Math.cos(t) * chord * 0.5 + chord * (n > 1 ? 0.18 : 0),
        y = Math.sin(t) * thick * 0.5;
      vertices.push(
        x * Math.cos(twist) - y * Math.sin(twist),
        x * Math.sin(twist) + y * Math.cos(twist),
        r,
      );
      if (n && r) {
        const a = (n - 1) * sides + i,
          b = (n - 1) * sides + ((i + 1) % sides);
        faces.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  });
  const blade = new BufferGeometry();
  blade.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(vertices), 3),
  );
  blade.setIndex(faces);
  blade.computeVertexNormals();
  const blades = [0, 1, 2].map((i) =>
    blade
      .clone()
      .rotateY((i * Math.PI * 2) / 3)
      .toNonIndexed(),
  );
  const nose = new SphereGeometry(0.034, 12, 8).scale(1, 1.5, 1).toNonIndexed();
  nose.deleteAttribute("uv");
  return mergeGeometries([...blades, nose]);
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
    // Scaled by hub height.
    make: () => upright(new CylinderGeometry(1.45, 2.3, 1, 16), 1),
    color: "#e9eeee",
  },
  nacelle: {
    make: () =>
      mergeGeometries([
        new BoxGeometry(3.6, 10, 3.8).translate(0, 2, 0.6),
        new BoxGeometry(2.4, 1.6, 1).translate(0, 5.6, 3),
      ]),
    color: "#e4eaea",
  },
  // Scaled by rotor radius.
  rotor: { make: rotor, color: "#f4f7f7" },
  panel: { make: () => new BoxGeometry(1, 1, 0.12), color: "#26405f" },
  steel: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#aeb8b8",
  },
  roof: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#c3c7c4",
  },
  tank: {
    make: () => upright(new CylinderGeometry(1, 1, 1, 28), 1),
    color: "#e1e2dc",
  },
  cap: {
    make: () =>
      new SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(
        Math.PI / 2,
      ),
    color: "#cfd9d5",
  },
  transformer: {
    make: () =>
      mergeGeometries([
        new BoxGeometry(4.2, 6.4, 4).translate(0, 0, 2.4),
        new BoxGeometry(1.4, 5.6, 3.2).translate(-3, 0, 2.2),
        new BoxGeometry(1.4, 5.6, 3.2).translate(3, 0, 2.2),
        ...[-1.8, 0, 1.8].map((y) =>
          new BoxGeometry(0.3, 0.3, 2.4).translate(0.8, y, 5.6),
        ),
      ]),
    color: "#8d9a95",
  },
  box: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#b4b9b5",
  },
  container: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#e6e8ea",
  },
  pad: {
    make: () => new BoxGeometry(1, 1, 1).translate(0, 0, 0.5),
    color: "#c2bcae",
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

/** A wind turbine. Typical sizes fill in for the ones nobody has recorded. */
export function turbine([x, y, z]: Point3, hub: number, rotor: number) {
  const radius = (rotor || 116) / 2;
  // Blade tips keep clear of the ground whatever the source says.
  const height = Math.max(hub || 90, radius + 18);
  return [
    { part: "mast", at: [x, y, z], size: [1, 1, height] },
    { part: "nacelle", at: [x, y, z + height], size: [1, 1, 1] },
    {
      part: "rotor",
      at: [x, y - 4.4, z + height + 0.6],
      size: [radius, radius, radius],
    },
  ] as Placed[];
}

export type Building = {
  /** Corners in metres around the scene origin, counterclockwise. */
  ring: [number, number][];
  base: number;
  height: number;
};
/** Extruded footprints. Corners keep the ground height for casting shadows. */
export function blocks(list: Building[]) {
  const position: number[] = [],
    normal: number[] = [],
    color: number[] = [],
    base: number[] = [];
  const tone = new Color();
  list.forEach((b, n) => {
    const corners = b.ring.map(([x, y]) => new Vector2(x, y));
    const top = b.base + b.height;
    const push = (p: Vector2, z: number, facing: Point3) => {
      position.push(p.x, p.y, z);
      normal.push(...facing);
      color.push(...tone.toArray());
      base.push(b.base);
    };
    tone.set(["#c9cbc6", "#bdbfb9", "#d3d2ca"][n % 3]);
    for (const face of ShapeUtils.triangulateShape(corners, []))
      for (const i of face) push(corners[i], top, [0, 0, 1]);
    tone.set(["#a9aca7", "#9fa5a5", "#b2ada2"][n % 3]);
    corners.forEach((a, i) => {
      const c = corners[(i + 1) % corners.length],
        length = a.distanceTo(c) || 1;
      const facing: Point3 = [(c.y - a.y) / length, (a.x - c.x) / length, 0];
      const foot = b.base - 3;
      for (const [p, z] of [
        [a, foot],
        [c, foot],
        [c, top],
        [a, foot],
        [c, top],
        [a, top],
      ] as const)
        push(p, z, facing);
    });
  });
  const g = new BufferGeometry();
  for (const [name, values, size] of [
    ["position", position, 3],
    ["normal", normal, 3],
    ["color", color, 3],
    ["base", base, 1],
  ] as const)
    g.setAttribute(name, new BufferAttribute(new Float32Array(values), size));
  return g;
}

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
          return turbine([a, b, 0], 0, 0);
        },
      );
    }
    case "solar": {
      const n = count(mw * 2, 12, 700);
      return rows(n, 11, 64, count(Math.sqrt(n * 5), 6, 60)).map(([x, y]) =>
        put("panel", [x, y, 2.4], [4.4, 58, 1]),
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

/** Generic bays inside a mapped yard outline. x runs along the short side. */
export function bays(long: number, short: number, kv: number): Placed[] {
  const high = kv >= 345 ? 16 : kv >= 115 ? 11 : 7;
  const step = kv >= 345 ? 26 : kv >= 115 ? 17 : 12;
  const out: Placed[] = [
    { part: "pad", at: [0, 0, -3], size: [short, long, 3.4] },
  ];
  const across = short * 0.72,
    n = Math.min(14, Math.floor((long * 0.8) / step));
  if (across < 8) return out;
  const steel = (at: Point3, size: Point3) =>
    out.push({ part: "steel", at, size });
  for (let i = 0; i < n; i++) {
    const y = (i - (n - 1) / 2) * step;
    const width = Math.min(across, step * 2.6);
    for (const x of [-width / 2, 0, width / 2])
      steel([x, y, 0], [0.5, 0.5, high]);
    steel([0, y, high], [width, 0.6, 0.7]);
    // Breakers and switches stand between the bays.
    for (const x of [-width / 4, width / 4])
      steel([x, y + step * 0.4, 0], [1.6, 1.2, high * 0.35]);
  }
  // Rigid bus along the yard.
  if (n > 1)
    for (const x of [-3, 0, 3])
      steel([x, 0, high * 0.62], [0.25, (n - 1) * step, 0.25]);
  out.push({
    part: "roof",
    at: [short * 0.36, -long * 0.38, 0],
    size: [Math.min(9, short * 0.2), Math.min(16, long * 0.14), 3.6],
  });
  return out;
}
