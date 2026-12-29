import type { CustomLayerInterface, Map as MapView } from "maplibre-gl";
import type { Frame } from "./radar.ts";
import { fine, level, spread } from "./radarScan.ts";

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
const box = [54 / 360, merc(50), 114 / 360, merc(24)];
const vertex = `#version 300 es
uniform mat4 matrix; uniform vec4 box; in vec2 corner; out vec2 at;
void main() {
  at = mix(box.xy, box.zw, corner);
  gl_Position = matrix * vec4(at, 0., 1.);
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D now, before, ramp; uniform float blend; in vec2 at; out vec4 color;
const vec2 size = vec2(${fine.width}., ${fine.height}.);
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
  float lat = degrees(atan(sinh(3.14159265359 * (1. - 2. * at.y))));
  vec2 uv = vec2((at.x * 360. - 54.) / 60., (50. - lat) / 26.);
  vec2 px = fwidth(uv);
  color = paint(now, uv, px);
  if (blend < 1.) color = mix(paint(before, uv, px), color, blend);
  // Ease out at the edge of the area, where a storm may continue.
  vec2 edge = min(uv, 1. - uv) * vec2(60., 26.);
  color *= smoothstep(0., .7, min(edge.x, edge.y));
}`;

/** Draws measured scans. Changing scans dissolves; it never moves an echo. */
export class RadarLayer implements CustomLayerInterface {
  id = "echo";
  type = "custom" as const;
  private map?: MapView;
  private gl?: WebGL2RenderingContext;
  private program?: WebGLProgram;
  private buffer?: WebGLBuffer | null;
  private textures: (WebGLTexture | null)[] = [];
  private where: Record<string, WebGLUniformLocation | null> = {};
  private grid = new Uint8Array(fine.width * fine.height);
  private next?: Frame | null;
  private shown = false;
  private had = false;
  private since = 0;
  private still: boolean;
  constructor(still: boolean) {
    this.still = still;
  }
  show(frame: Frame | undefined) {
    this.next = frame ?? null;
    this.map?.triggerRepaint();
  }
  onAdd(map: MapView, context: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = context as WebGL2RenderingContext;
    this.map = map;
    this.gl = gl;
    const program = (this.program = gl.createProgram()!);
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error("Radar drawing failed: " + gl.getProgramInfoLog(program));
    for (const name of ["matrix", "box", "now", "before", "ramp", "blend"])
      this.where[name] = gl.getUniformLocation(program, name);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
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
    let { width, height } = fine;
    let grid = spread(frame.echo!, this.grid);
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
    {
      defaultProjectionData,
    }: { defaultProjectionData: { mainMatrix: Iterable<number> } },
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
    const blend =
      this.still || !this.had
        ? 1
        : Math.min(1, (performance.now() - this.since) / 280);
    gl.useProgram(this.program!);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
    const corner = gl.getAttribLocation(this.program!, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(corner, 0);
    gl.uniformMatrix4fv(
      this.where.matrix,
      false,
      new Float32Array(defaultProjectionData.mainMatrix),
    );
    gl.uniform4fv(this.where.box, box);
    gl.uniform1f(this.where.blend, blend);
    ["now", "before", "ramp"].forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
      gl.uniform1i(this.where[name], i);
    });
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (blend < 1) this.map!.triggerRepaint();
  }
  onRemove() {
    const gl = this.gl!;
    this.textures.forEach((t) => gl.deleteTexture(t));
    gl.deleteBuffer(this.buffer!);
    gl.deleteProgram(this.program!);
  }
}
