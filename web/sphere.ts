import type { Position } from "geojson";

// The globe for browsers without WebGL. Everything here is plain arithmetic,
// drawn on a 2D canvas by BasicGlobe.tsx.
export type Vec = [number, number, number];
export type Camera3 = { lng: number; lat: number; zoom: number };
export type Size = { w: number; h: number };
/** Where the sphere sits on screen and how it is turned. */
export type View3 = {
  /** Screen right, up and toward the viewer, as directions on the globe. */
  right: Vec;
  up: Vec;
  out: Vec;
  /** Radius and middle of the sphere in pixels. */
  r: number;
  x: number;
  y: number;
};
const rad = Math.PI / 180;
export const home = { lng: -96.5, lat: 34.5 };
export const limits = { near: 24, far: 0.16 };

export function onSphere([lng, lat]: Position): Vec {
  const c = Math.cos(lat * rad);
  return [
    c * Math.cos(lng * rad),
    c * Math.sin(lng * rad),
    Math.sin(lat * rad),
  ];
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: Vec, p: number, b: Vec, q: number): Vec => [
  a[0] * p + b[0] * q,
  a[1] * p + b[1] * q,
  a[2] * p + b[2] * q,
];

/** The same framing as the full globe: the whole country, tilted. */
export function view3(cam: Camera3, { w, h }: Size): View3 {
  const level = Math.min(4.05, Math.log2(Math.min(w / 1000, h / 480)) + 3.7);
  const fitted = (512 * 2 ** level) / (2 * Math.PI * Math.cos(home.lat * rad));
  // Seen from far away the globe stands upright in the middle.
  const tilt =
    (w < 760 ? 34 : 54) *
    rad *
    Math.max(0, Math.min(1, (cam.zoom - 0.3) / 0.6));
  const [sl, cl] = [Math.sin(cam.lng * rad), Math.cos(cam.lng * rad)];
  const [sp, cp] = [Math.sin(cam.lat * rad), Math.cos(cam.lat * rad)];
  const north: Vec = [-sp * cl, -sp * sl, cp],
    zenith: Vec = [cp * cl, cp * sl, sp];
  const r = fitted * cam.zoom;
  return {
    right: [-sl, cl, 0],
    up: mix(north, Math.cos(tilt), zenith, Math.sin(tilt)),
    out: mix(zenith, Math.cos(tilt), north, -Math.sin(tilt)),
    r,
    x: w / 2,
    // A little low on wide screens, so the horizon shows.
    y: h * (w < 760 ? 0.5 : 0.56) + r * Math.sin(tilt),
  };
}

/** Screen x and y, and a depth that is negative on the far side. */
export function toScreen(v: View3, p: Vec, lift = 0): Vec {
  const s = v.r + lift;
  return [v.x + s * dot(p, v.right), v.y - s * dot(p, v.up), dot(p, v.out)];
}
/** The place under a pixel, or nothing when it is sky. */
export function toPlace(v: View3, x: number, y: number) {
  const a = (x - v.x) / v.r,
    b = (v.y - y) / v.r,
    d = 1 - a * a - b * b;
  if (d < 0) return;
  const p = mix(mix(v.right, a, v.up, b), 1, v.out, Math.sqrt(d));
  return {
    lng: Math.atan2(p[1], p[0]) / rad,
    lat: Math.asin(Math.max(-1, Math.min(1, p[2]))) / rad,
  };
}
const turn = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
export function pan3(cam: Camera3, size: Size, dx: number, dy: number) {
  const { r, up } = view3(cam, size);
  const cos = Math.cos(cam.lat * rad);
  // How far one pixel moves up the map shrinks with the tilt.
  const lean = up[2] / cos || 1;
  return {
    ...cam,
    lng: turn(cam.lng - dx / (r * Math.max(0.2, cos)) / rad),
    lat: Math.max(
      -75,
      Math.min(80, cam.lat + dy / (r * Math.max(0.5, Math.min(1, lean))) / rad),
    ),
  };
}
/** Zoom while the place under the pointer stays put. */
export function zoom3(
  cam: Camera3,
  size: Size,
  by: number,
  at?: [number, number],
): Camera3 {
  const next = {
    ...cam,
    zoom: Math.max(limits.far, Math.min(limits.near, cam.zoom * by)),
  };
  if (!at) return next;
  const was = toPlace(view3(cam, size), ...at),
    now = toPlace(view3(next, size), ...at);
  if (!was || !now) return next;
  return {
    ...next,
    lng: turn(cam.lng + turn(was.lng - now.lng)),
    lat: Math.max(-75, Math.min(80, cam.lat + was.lat - now.lat)),
  };
}

/** A line on the sphere as x, y, z triples, with a circle around it. */
export type Path3 = { at: Float32Array; middle: Vec; reach: number };
/** Drop points closer together than `gap`, in sphere radii. Ends are kept. */
export function path3(line: Position[], gap = 0): Path3 {
  const kept: number[] = [];
  let last: Vec | undefined;
  line.forEach((c, i) => {
    const p = onSphere(c);
    if (
      last &&
      i < line.length - 1 &&
      Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < gap
    )
      return;
    kept.push(...p);
    last = p;
  });
  const sum: Vec = [0, 0, 0];
  for (let i = 0; i < kept.length; i++) sum[i % 3] += kept[i];
  const n = Math.hypot(...sum) || 1;
  const middle: Vec = [sum[0] / n, sum[1] / n, sum[2] / n];
  let reach = 0;
  for (let i = 0; i < kept.length; i += 3)
    reach = Math.max(
      reach,
      Math.hypot(
        kept[i] - middle[0],
        kept[i + 1] - middle[1],
        kept[i + 2] - middle[2],
      ),
    );
  return { at: new Float32Array(kept), middle, reach };
}
export function inSight(v: View3, p: Path3, { w, h }: Size) {
  const [x, y, depth] = toScreen(v, p.middle),
    far = p.reach * v.r;
  return depth > -p.reach && x > -far && x < w + far && y > -far && y < h + far;
}

/** A block of decoded map tiles at one zoom level. */
export type Photo = {
  z: number;
  /** First tile, and the size in pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  pixels: Uint32Array;
};
/**
 * Paint the sphere into `out`, one value for every `step` screen pixels.
 * Photos run from coarse to fine. The finest that covers a pixel wins.
 * `smooth` blends neighbouring photo pixels, so nothing looks blocky up close.
 */
export function paint(
  out: Uint32Array,
  cols: number,
  rows: number,
  step: number,
  v: View3,
  photos: Photo[],
  smooth = false,
) {
  const { right, up, out: front, r } = v;
  const fine = [...photos].reverse().map((p) => ({
    ...p,
    size: 256 * 2 ** p.z,
    left: p.x * 256,
    top: p.y * 256,
    // Web map tiles stop at 85 degrees. The last row fills the pole.
    world: p.w === 256 * 2 ** p.z,
  }));
  for (let j = 0, k = 0; j < rows; j++) {
    const b = (v.y - (j + 0.5) * step) / r,
      bb = 1 - b * b;
    for (let i = 0; i < cols; i++, k++) {
      const a = ((i + 0.5) * step - v.x) / r,
        d = bb - a * a;
      if (d <= 0) {
        out[k] = 0;
        continue;
      }
      const c = Math.sqrt(d);
      const px = right[0] * a + up[0] * b + front[0] * c,
        py = right[1] * a + up[1] * b + front[1] * c,
        pz = right[2] * a + up[2] * b + front[2] * c;
      const mx = Math.atan2(py, px) / (2 * Math.PI) + 0.5,
        my = 0.5 - Math.log((1 + pz) / (1 - pz)) / (4 * Math.PI);
      let color = 0;
      for (const p of fine) {
        const sx = mx * p.size - p.left;
        let sy = my * p.size - p.top;
        if (p.world) sy = Math.max(0, Math.min(p.h - 1, sy));
        if (sx < 0 || sy < 0 || sx >= p.w || sy >= p.h) continue;
        const at = (sy | 0) * p.w + (sx | 0);
        color = p.pixels[at];
        if (color >>> 24 !== 255) continue;
        if (!smooth) break;
        const fx = sx - 0.5,
          fy = sy - 0.5,
          x = Math.floor(fx),
          y = Math.floor(fy);
        if (x < 0 || y < 0 || x + 1 >= p.w || y + 1 >= p.h) break;
        const nw = p.pixels[y * p.w + x],
          ne = p.pixels[y * p.w + x + 1],
          sw = p.pixels[(y + 1) * p.w + x],
          se = p.pixels[(y + 1) * p.w + x + 1];
        // Beside a gap the nearest pixel stands alone.
        if ((nw & ne & sw & se) >>> 24 !== 255) break;
        const e = fx - x,
          s = fy - y,
          a0 = (1 - e) * (1 - s),
          a1 = e * (1 - s),
          a2 = (1 - e) * s,
          a3 = e * s;
        const part = (n: number) =>
          (((nw >> n) & 255) * a0 +
            ((ne >> n) & 255) * a1 +
            ((sw >> n) & 255) * a2 +
            ((se >> n) & 255) * a3) |
          0;
        color = 0xff000000 | (part(16) << 16) | (part(8) << 8) | part(0);
        break;
      }
      if (color >>> 24 !== 255) color = 0xff2a1a0c;
      // Darker toward the rim, as a lit ball is.
      const light = 125 * (0.42 + 0.58 * Math.min(1, c * 1.7));
      out[k] =
        0xff000000 |
        (((((color >> 16) & 255) * light) >> 8) << 16) |
        (((((color >> 8) & 255) * light) >> 8) << 8) |
        (((color & 255) * light) >> 8);
    }
  }
}
