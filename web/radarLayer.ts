import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapView,
} from "maplibre-gl";
import { metresPerPixel, Programs, sheet } from "./globe/projection.ts";
import type { Frame } from "./radar.ts";
import { areas, level, spread, type Area, type AreaId } from "./radarScan.ts";

/** Reflectivity, color and opacity. The legend and the map share these. */
export const stops: [number, string, number][] = [
  [5, "#5d95a8", 0],
  [12, "#3f86bd", 0.42],
  [20, "#1fa77d", 0.66],
  [28, "#22c552", 0.8],
  [36, "#0f8a33", 0.88],
  [40, "#f5e63b", 0.92],
  [45, "#f6ad25", 0.95],
  [50, "#ef4a2c", 0.97],
  [57, "#b3142e", 1],
  [63, "#d934b8", 1],
  [70, "#a98cf0", 1],
  [80, "#ffffff", 1],
];
/** One RGBA texel per level, interpolated between the stops. */
export function ramp() {
  const out = new Uint8Array(1024);
  const rgb = (c: string) =>
    [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  for (let v = level(stops[0][0]); v < 256; v++) {
    const dbz = Math.min((v - 1) / 3, 80);
    const n = Math.max(
      1,
      stops.findIndex(([d]) => d >= dbz),
    );
    const [a, b] = [stops[n - 1], stops[n]],
      t = Math.max(0, (dbz - a[0]) / (b[0] - a[0]));
    const from = rgb(a[1]),
      to = rgb(b[1]);
    for (let i = 0; i < 3; i++)
      out[4 * v + i] = Math.round(from[i] + (to[i] - from[i]) * t);
    out[4 * v + 3] = Math.round(255 * (a[2] + (b[2] - a[2]) * t));
  }
  return out;
}

const merc = (lat: number) =>
  (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
const frame = ({ west, north, across, down }: Area) => [
  (west + 180) / 360,
  merc(north),
  (west + 180 + across) / 360,
  merc(north - down),
];
/** Position inside an area from web Mercator. Rows are even in latitude. */
const inside = `
uniform vec4 span;
vec2 within(vec2 at) {
  float lat = degrees(atan(sinh(3.14159265359 * (1. - 2. * at.y))));
  return vec2(at.x * 360. - span.x, span.y - lat) / span.zw;
}`;
const vertex = `${inside}
uniform vec4 box; uniform sampler2D now, before; uniform float blend, lift, base;
in vec2 corner; out vec2 at;
float echo(sampler2D t, vec2 uv) { return smoothstep(.06, .82, textureLod(t, uv, 3.).r); }
void main() {
  at = mix(box.xy, box.zw, corner);
  float metres = base;
  if (lift > 0.) {
    vec2 uv = within(at);
    metres += lift * mix(echo(before, uv), echo(now, uv), blend);
  }
  gl_Position = place(at, metres);
}`;
const fragment = `${inside}
uniform sampler2D now, before, ramp; uniform float blend, strength, solid; in vec2 at; out vec4 color;
uniform vec2 size;
// Cubic B-spline from four bilinear reads. It rounds the 1 km squares and
// never exceeds the measured values around it.
float smoothed(sampler2D t, vec2 uv, float wide) {
  float far = textureLod(t, uv, max(0., log2(wide) - .6)).r;
  if (wide > 2.) return far;
  vec2 p = uv * size - .5, f = fract(p), i = p - f;
  vec2 a = (1. - f) * (1. - f) * (1. - f) / 6., d = f * f * f / 6.;
  vec2 b = 2. / 3. - f * f + f * f * f / 2., c = 1. - a - b - d;
  vec2 g = a + b, h = c + d;
  vec2 l = (i - .5 + b / g) / size, r = (i + 1.5 + d / h) / size;
  float near = (textureLod(t, l, 0.).r * g.x + textureLod(t, vec2(r.x, l.y), 0.).r * h.x) * g.y
    + (textureLod(t, vec2(l.x, r.y), 0.).r * g.x + textureLod(t, r, 0.).r * h.x) * h.y;
  return mix(near, far, smoothstep(1., 2., wide));
}
vec4 paint(sampler2D t, vec2 uv, vec2 px) {
  float wide = max(px.x * size.x, px.y * size.y);
  float v = smoothed(t, uv, wide);
  vec4 c = texture(ramp, vec2(v * 255. / 256. + .5 / 256., .5));
  // Light the intensity like a surface from the northwest.
  vec2 e = max(px * 1.5, 1. / size);
  float slope = smoothed(t, uv - e, wide) - smoothed(t, uv + e, wide);
  c.rgb *= clamp(1. - slope * 1.6, .72, 1.3);
  // A soft shadow on the ground beyond the southeast edge.
  float dark = texture(ramp, vec2(smoothed(t, uv - e * 4., wide), .5)).a * .38;
  return vec4(c.rgb * c.a, c.a + dark * (1. - c.a));
}
void main() {
  vec2 uv = within(at);
  vec2 px = fwidth(uv);
  color = paint(now, uv, px);
  if (blend < 1.) color = mix(paint(before, uv, px), color, blend);
  // Ease out at the edge of the area, where a storm may continue.
  vec2 edge = min(uv, 1. - uv) * span.zw;
  color *= strength * smoothstep(0., .7, min(edge.x, edge.y));
  // Clear air must not hide what stands behind it.
  if (solid > 0. && color.a < .02) discard;
}`;

export type Raise = {
  /** Height of the strongest echoes on screen, in pixels. */
  pixels: number;
  /** Clearance above sea level in metres. */
  base?: number;
  /** Opacity, so the grid below stays readable. */
  strength?: number;
  /** Fade out close to the ground. */
  fade?: boolean;
};

/** Draws measured scans. Changing scans dissolves; it never moves an echo. */
export class RadarLayer implements CustomLayerInterface {
  readonly id: string;
  type = "custom" as const;
  private map?: MapView;
  private gl?: WebGL2RenderingContext;
  readonly renderingMode: "2d" | "3d";
  private programs = new Programs(vertex, fragment);
  private buffer?: WebGLBuffer | null;
  private faces?: WebGLBuffer | null;
  private count = 0;
  private textures: (WebGLTexture | null)[] = [];
  private area: Area;
  private grid: Uint8Array;
  private next?: Frame | null;
  private shown = false;
  private had = false;
  private since = 0;
  private still: boolean;
  private raise?: Raise;
  constructor(still: boolean, raise?: Raise, area: AreaId = "conus") {
    this.id = area === "conus" ? "echo" : "echo-" + area;
    this.area = areas[area];
    this.grid = new Uint8Array(this.area.width * this.area.height);
    this.still = still;
    this.raise = raise;
    this.renderingMode = raise ? "3d" : "2d";
  }
  show(frame: Frame | undefined) {
    this.next = frame ?? null;
    this.map?.triggerRepaint();
  }
  onAdd(map: MapView, context: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = context as WebGL2RenderingContext;
    this.map = map;
    this.gl = gl;
    // A flat map needs one square. A globe or a raised surface needs many.
    const { corners, faces } = this.raise
      ? sheet(
          Math.max(100, this.area.across * 5),
          Math.max(85, this.area.down * 5),
        )
      : sheet(1, 1);
    this.count = faces.length;
    this.buffer = gl.createBuffer();
    this.faces = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.faces);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
    this.textures = [0, 1, 2].map(() => gl.createTexture());
    this.unpack();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[2]);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      256,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      ramp(),
    );
    this.sampling(gl.LINEAR);
  }
  private unpack() {
    const gl = this.gl!;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
  }
  private sampling(small: number) {
    const gl = this.gl!;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  private upload(frame: Frame) {
    const gl = this.gl!;
    let { width, height } = this.area;
    let grid = spread(frame.echo!, this.grid, width);
    // Older phones cap textures at 4096. Keep the strongest of each square.
    if (gl.getParameter(gl.MAX_TEXTURE_SIZE) < width) {
      const half = new Uint8Array((width * height) / 4);
      for (let i = 0; i < grid.length; i++) {
        const j =
          (Math.floor(i / width) >> 1) * (width / 2) + ((i % width) >> 1);
        if (grid[i] > half[j]) half[j] = grid[i];
      }
      grid = half;
      width /= 2;
      height /= 2;
    }
    this.textures = [this.textures[1], this.textures[0], this.textures[2]];
    this.unpack();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[0]);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      width,
      height,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      grid,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    this.sampling(gl.LINEAR_MIPMAP_LINEAR);
  }
  render(
    _gl: WebGLRenderingContext | WebGL2RenderingContext,
    args: CustomRenderMethodInput,
  ) {
    const gl = this.gl!;
    if (this.next !== undefined) {
      this.had = this.shown;
      this.shown = !!this.next?.echo;
      if (this.next?.echo) this.upload(this.next);
      this.next = undefined;
      this.since = performance.now();
    }
    if (!this.shown) return;
    const { raise } = this,
      zoom = this.map!.getZoom(),
      { lat } = this.map!.getCenter();
    const strength =
      (raise?.strength ?? 1) *
      (raise?.fade ? Math.max(0, Math.min(1, (12.4 - zoom) / 1.6)) : 1);
    if (!strength) return;
    const blend =
      this.still || !this.had
        ? 1
        : Math.min(1, (performance.now() - this.since) / 280);
    const { where, program } = this.programs.use(gl, args, lat);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.faces!);
    const corner = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(corner, 0);
    gl.uniform4fv(where("box"), frame(this.area));
    const { west, north, across, down, width, height } = this.area;
    gl.uniform4f(where("span"), west + 180, north, across, down);
    gl.uniform2f(where("size"), width, height);
    gl.uniform1f(where("blend"), blend);
    gl.uniform1f(where("strength"), strength);
    gl.uniform1f(where("solid"), raise ? 1 : 0);
    gl.uniform1f(where("base"), raise?.base ?? 0);
    gl.uniform1f(
      where("lift"),
      (raise?.pixels ?? 0) * metresPerPixel(zoom, lat),
    );
    ["now", "before", "ramp"].forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
      gl.uniform1i(where(name), i);
    });
    if (raise) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
    } else gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    gl.disableVertexAttribArray(corner);
    if (blend < 1) this.map!.triggerRepaint();
  }
  onRemove() {
    const gl = this.gl!;
    this.textures.forEach((t) => gl.deleteTexture(t));
    gl.deleteBuffer(this.buffer!);
    gl.deleteBuffer(this.faces!);
    this.programs.dispose(gl);
  }
}
