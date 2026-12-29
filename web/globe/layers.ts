import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapView,
} from "maplibre-gl";
import { pickColumn } from "../scene/plants.ts";
import { direction, sun } from "../scene/sun.ts";
import { mercator } from "../scene/terrain.ts";
import {
  metresPerPixel,
  Programs,
  project,
  sheet,
  type View,
} from "./projection.ts";

type Context = WebGLRenderingContext | WebGL2RenderingContext;

export type Column = {
  ref: string;
  lng: number;
  lat: number;
  /** Height on screen in pixels, seen from the side. */
  pixels: number;
  /** Half its width in pixels at the national view. */
  width: number;
  color: string;
};
const sides = 6;
/** Numbers stored for each column. */
const stride = 8;
/** A six-sided prism with a lid: x, y, height and shade for each corner. */
export function prism() {
  const out: number[] = [];
  const turn = (i: number) => (2 * Math.PI * (i + 0.5)) / sides;
  for (let i = 0; i < sides; i++) {
    const [a, b] = [turn(i), turn(i + 1)];
    const p = [Math.cos(a), Math.sin(a)],
      q = [Math.cos(b), Math.sin(b)];
    // Lit from the west, so neighbouring faces read apart.
    const shade = 0.78 - 0.2 * Math.cos((a + b) / 2);
    out.push(...p, 0, shade, ...q, 0, shade, ...p, 1, shade);
    out.push(...q, 0, shade, ...q, 1, shade, ...p, 1, shade);
    out.push(0, 0, 1, 1.15, ...p, 1, 1.15, ...q, 1, 1.15);
  }
  return new Float32Array(out);
}

/** Columns that stand on the globe or the flat map. */
export class ColumnLayer implements CustomLayerInterface {
  id: string;
  type = "custom" as const;
  renderingMode = "3d" as const;
  private map?: MapView;
  private gl?: WebGL2RenderingContext;
  private programs = new Programs(
    `in vec4 corner; in vec4 spot; in vec3 tint;
in float from;
uniform float pixel; uniform float rise; uniform float grow; uniform float moved;
out vec3 color;
void main() {
  vec2 at = spot.xy + corner.xy * spot.w * grow * pixel * unit(spot.y);
  color = tint * corner.w * mix(.62, 1.12, corner.z);
  gl_Position = place(at, corner.z * mix(from, spot.z, moved) * pixel * rise);
}`,
    `in vec3 color; out vec4 shown;
void main() { shown = vec4(color, 1.); }`,
  );
  private shape?: WebGLBuffer;
  private spots?: WebGLBuffer;
  private columns: Column[] = [];
  private changed = true;
  private born = 0;
  /** Heights the columns are leaving, by ref, and when they set off. */
  private from = new Map<string, number>();
  private left = 0;
  private still: boolean;
  private view?: View;
  private pixel = 1;
  constructor(id: string, still: boolean) {
    this.id = id;
    this.still = still;
  }
  private moved(now: number) {
    const t = this.still ? 1 : Math.min(1, (now - this.left) / 650);
    return t * t * (3 - 2 * t);
  }
  set(columns: Column[], grow = false) {
    const now = performance.now(),
      part = this.moved(now);
    this.from = new Map(
      this.columns.map((c) => {
        const start = this.from.get(c.ref) ?? c.pixels;
        return [c.ref, start + (c.pixels - start) * part];
      }),
    );
    this.left = now;
    this.columns = columns;
    this.changed = true;
    if (grow) this.born = 0;
    this.map?.triggerRepaint();
  }
  onAdd(map: MapView, context: Context) {
    const gl = (this.gl = context as WebGL2RenderingContext);
    this.map = map;
    this.shape = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shape);
    gl.bufferData(gl.ARRAY_BUFFER, prism(), gl.STATIC_DRAW);
    this.spots = gl.createBuffer();
  }
  private upload() {
    const gl = this.gl!;
    const rows = new Float32Array(stride * this.columns.length);
    this.columns.forEach((c, i) => {
      const n = parseInt(c.color.slice(1), 16);
      rows.set(
        [
          ...mercator(c.lng, c.lat),
          c.pixels,
          c.width,
          (n >> 16) / 255,
          ((n >> 8) & 255) / 255,
          (n & 255) / 255,
          this.from.get(c.ref) ?? c.pixels,
        ],
        stride * i,
      );
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spots!);
    gl.bufferData(gl.ARRAY_BUFFER, rows, gl.DYNAMIC_DRAW);
    this.changed = false;
  }
  render(_gl: Context, args: CustomRenderMethodInput) {
    const gl = this.gl!,
      map = this.map!;
    const now = performance.now();
    this.born ||= now;
    if (this.changed) this.upload();
    const { lat } = map.getCenter(),
      zoom = map.getZoom();
    const canvas = map.getCanvas(),
      data = args.defaultProjectionData;
    this.pixel = metresPerPixel(zoom, lat);
    this.view = {
      main: data.mainMatrix as ArrayLike<number>,
      fallback: data.fallbackMatrix as ArrayLike<number>,
      transition: data.projectionTransition,
      plane: data.clippingPlane,
      lat,
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    };
    if (!this.columns.length) return;
    const age = this.still ? 1 : Math.min(1, (now - this.born) / 1600);
    const { where, program } = this.programs.use(gl, args, lat);
    gl.uniform1f(where("pixel"), this.pixel);
    gl.uniform1f(where("rise"), Math.max(0.001, 1 - (1 - age) ** 3));
    gl.uniform1f(where("grow"), Math.max(0.6, Math.min(3, 0.35 * zoom - 0.4)));
    const moved = this.moved(now);
    gl.uniform1f(where("moved"), moved);
    gl.bindVertexArray(null);
    const read = (name: string, size: number, stride: number, at: number) => {
      const slot = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride, at);
      gl.vertexAttribDivisor(slot, stride ? 1 : 0);
      return slot;
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shape!);
    const slots = [read("corner", 4, 0, 0)];
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spots!);
    const step = 4 * stride;
    slots.push(
      read("spot", 4, step, 0),
      read("tint", 3, step, 16),
      read("from", 1, step, 28),
    );
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, sides * 9, this.columns.length);
    for (const slot of slots) {
      gl.vertexAttribDivisor(slot, 0);
      gl.disableVertexAttribArray(slot);
    }
    if (age < 1 || moved < 1) map.triggerRepaint();
  }
  /** The column under a point on the page. */
  pick(point: { x: number; y: number }, reach = 6) {
    const { view, pixel } = this;
    if (!view) return;
    const shown = this.columns.flatMap((c) => {
      const base = project(view, c.lng, c.lat, 0),
        top = project(view, c.lng, c.lat, c.pixels * pixel);
      return base && top ? [{ c, base, top }] : [];
    });
    return pickColumn(shown, [point.x, point.y], reach)?.c.ref;
  }
  onRemove() {
    const gl = this.gl!;
    gl.deleteBuffer(this.shape!);
    gl.deleteBuffer(this.spots!);
    this.programs.dispose(gl);
  }
}

/** Where the sun stands overhead, in the globe's axes. */
export const sunward = (at: number) => direction(sun(at, 0, 0));

/** A square sheet with one more row toward each pole. */
export function capped(n: number) {
  const { corners, faces } = sheet(n, n);
  const north = corners.length / 2,
    south = north + n + 1;
  const edge: number[] = [],
    extra: number[] = [];
  for (const y of [-1, 2]) for (let i = 0; i <= n; i++) edge.push(i / n, y);
  for (let i = 0; i < n; i++)
    extra.push(
      north + i,
      i,
      i + 1,
      south + i,
      north - n - 1 + i,
      north - n + i,
    );
  return {
    corners: new Float32Array([...corners, ...edge]),
    faces: new Uint32Array([...faces, ...extra]),
  };
}

/** Darkens the side of the globe that is in night at the chosen time. */
export class NightLayer implements CustomLayerInterface {
  id = "night";
  type = "custom" as const;
  private map?: MapView;
  private gl?: WebGL2RenderingContext;
  private programs = new Programs(
    `in vec2 corner; out vec2 at;
void main() {
  // Rows past the map's edge close the caps over the poles.
  float pole = corner.y < -.5 ? -32768. : corner.y > 1.5 ? 32767. : 0.;
  at = clamp(corner, 0., 1.);
  gl_Position = projectTile(at, vec2(0., pole));
}`,
    `uniform vec3 sun; in vec2 at; out vec4 shown;
void main() {
  float lng = (at.x - .5) * 6.28318530718, lat = atan(sinh(3.14159265359 * (1. - 2. * at.y)));
  vec3 here = vec3(sin(lng) * cos(lat), sin(lat), cos(lng) * cos(lat));
  // From sunset to the end of nautical twilight.
  float dark = 1. - smoothstep(-.208, .035, dot(here, sun));
  shown = vec4(vec3(.008, .02, .05), 1.) * dark * .7;
}`,
  );
  private corners?: WebGLBuffer;
  private faces?: WebGLBuffer;
  private count = 0;
  private sun: readonly number[] = [0, 0, 1];
  set(at: number) {
    this.sun = sunward(at);
    this.map?.triggerRepaint();
  }
  onAdd(map: MapView, context: Context) {
    const gl = (this.gl = context as WebGL2RenderingContext);
    this.map = map;
    // As fine as the ground, or a bright edge shows along the horizon.
    const { corners, faces } = capped(256);
    this.count = faces.length;
    this.corners = gl.createBuffer();
    this.faces = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.faces);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
  }
  render(_gl: Context, args: CustomRenderMethodInput) {
    const gl = this.gl!;
    const { where, program } = this.programs.use(
      gl,
      args,
      this.map!.getCenter().lat,
    );
    gl.uniform3fv(where("sun"), this.sun as number[]);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners!);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.faces!);
    const slot = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(slot, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    gl.disableVertexAttribArray(slot);
  }
  onRemove() {
    const gl = this.gl!;
    gl.deleteBuffer(this.corners!);
    gl.deleteBuffer(this.faces!);
    this.programs.dispose(gl);
  }
}
