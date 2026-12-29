import type { CustomRenderMethodInput } from "maplibre-gl";
import { mercator } from "../scene/terrain.ts";

export const circumference = 40075016.686;
const radius = 6371008.8;
const rad = Math.PI / 180;

/**
 * Places Web Mercator positions (0 to 1) at a height in metres. MapLibre's own
 * helper takes metres on the globe but map units once it flattens, so heights
 * would jump while zooming between the two.
 */
const place = `
uniform float vertical;
vec4 place(vec2 at, float metres) {
#ifdef GLOBE
  vec4 round = u_projection_matrix * vec4(projectToSphere(at, at) * (1. + metres / GLOBE_RADIUS), 1.);
  if (u_projection_transition > .999) return round;
  return mix(u_projection_fallback_matrix * vec4(at, metres * vertical, 1.), round, u_projection_transition);
#else
  return u_projection_matrix * vec4(at, metres * vertical, 1.);
#endif
}
/** Mercator units per metre at a mercator row. */
float unit(float y) { return cosh(PI * (1. - 2. * y)) / ${circumference.toFixed(3)}; }
`;

/** One drawing program for each map projection it meets. */
export class Programs {
  private made = new Map<
    string,
    { program: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }
  >();
  private vertex: string;
  private fragment: string;
  constructor(vertex: string, fragment: string) {
    this.vertex = vertex;
    this.fragment = fragment;
  }
  /** Select the program and set its projection. Returns a uniform lookup. */
  use(
    gl: WebGL2RenderingContext,
    { shaderData, defaultProjectionData: data }: CustomRenderMethodInput,
    lat: number,
  ) {
    let entry = this.made.get(shaderData.variantName);
    if (!entry) {
      const program = gl.createProgram()!;
      for (const [kind, source] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es\n${shaderData.vertexShaderPrelude}\n${shaderData.define}\n${place}\n${this.vertex}`,
        ],
        [
          gl.FRAGMENT_SHADER,
          `#version 300 es\nprecision highp float;\n${this.fragment}`,
        ],
      ] as const) {
        const shader = gl.createShader(kind)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw Error("Map drawing failed: " + gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error("Map drawing failed: " + gl.getProgramInfoLog(program));
      entry = { program, at: new Map() };
      this.made.set(shaderData.variantName, entry);
    }
    const { program, at } = entry;
    const where = (name: string) => {
      if (!at.has(name)) at.set(name, gl.getUniformLocation(program, name));
      return at.get(name)!;
    };
    gl.useProgram(program);
    const matrix = (name: string, value: Iterable<number>) =>
      gl.uniformMatrix4fv(where(name), false, new Float32Array(value));
    matrix("u_projection_matrix", data.mainMatrix as Iterable<number>);
    matrix(
      "u_projection_fallback_matrix",
      data.fallbackMatrix as Iterable<number>,
    );
    gl.uniform4fv(
      where("u_projection_tile_mercator_coords"),
      data.tileMercatorCoords,
    );
    gl.uniform4fv(where("u_projection_clipping_plane"), data.clippingPlane);
    gl.uniform1f(where("u_projection_transition"), data.projectionTransition);
    gl.uniform1f(where("vertical"), 1 / (circumference * Math.cos(lat * rad)));
    return { where, program };
  }
  dispose(gl: WebGL2RenderingContext) {
    for (const { program } of this.made.values()) gl.deleteProgram(program);
    this.made.clear();
  }
}

/** Unit vector in MapLibre's globe axes: east at 90°E, north, then 0°E. */
export function onSphere(lng: number, lat: number) {
  const flat = Math.cos(lat * rad);
  return [
    Math.sin(lng * rad) * flat,
    Math.sin(lat * rad),
    Math.cos(lng * rad) * flat,
  ] as const;
}

type Matrix = ArrayLike<number>;
const times = (m: Matrix, [x, y, z]: readonly number[]) =>
  [0, 1, 2, 3].map((i) => m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12]);

export type View = {
  main: Matrix;
  fallback: Matrix;
  /** 1 on the globe, 0 once flat. */
  transition: number;
  /** Points on the far side of the globe fall below this plane. */
  plane: ArrayLike<number>;
  lat: number;
  width: number;
  height: number;
};
/** The drawing's placement, on the page. Null when it cannot be seen. */
export function project(
  v: View,
  lng: number,
  lat: number,
  metres: number,
): [number, number] | null {
  const flat = () => {
    const [x, y] = mercator(lng, lat);
    const z = metres / (circumference * Math.cos(v.lat * rad));
    return times(v.transition > 0 ? v.fallback : v.main, [x, y, z]);
  };
  let clip: number[];
  if (v.transition > 0) {
    const at = onSphere(lng, lat).map((n) => n * (1 + metres / radius));
    const [a, b, c, d] = Array.from(v.plane);
    if (at[0] * a + at[1] * b + at[2] * c + d < 0) return null;
    clip = times(v.main, at);
    if (v.transition < 0.999) {
      const other = flat();
      clip = clip.map((n, i) => other[i] + (n - other[i]) * v.transition);
    }
  } else clip = flat();
  if (clip[3] <= 0) return null;
  return [
    ((clip[0] / clip[3] + 1) * v.width) / 2,
    ((1 - clip[1] / clip[3]) * v.height) / 2,
  ];
}

/** Metres per screen pixel at the middle of the view. */
export const metresPerPixel = (zoom: number, lat: number) =>
  (circumference * Math.cos(lat * rad)) / (512 * 2 ** zoom);

/** A grid of triangles over the unit square. */
export function sheet(columns: number, rows: number) {
  const corners = new Float32Array(2 * (columns + 1) * (rows + 1));
  for (let j = 0, k = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      corners[k++] = i / columns;
      corners[k++] = j / rows;
    }
  const faces = new Uint32Array(6 * columns * rows);
  for (let j = 0, k = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i,
        b = a + columns + 1;
      faces.set([a, a + 1, b, a + 1, b + 1, b], k);
      k += 6;
    }
  return { corners, faces };
}
