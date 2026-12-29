import type { Map as MapView } from "maplibre-gl";

type V3 = [number, number, number];
type View = {
  lng: number;
  lat: number;
  pitch: number;
  bearing: number;
};
const rad = Math.PI / 180;
const add = (a: V3, b: V3, s = 1): V3 => [
  a[0] + b[0] * s,
  a[1] + b[1] * s,
  a[2] + b[2] * s,
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scaled = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const unit = (a: V3) => scaled(a, 1 / Math.hypot(...a));

/** Which way the map camera faces, on the globe's own axes. */
export function camera({ lng, lat, pitch, bearing }: View) {
  const [l, f, p, b] = [lng * rad, lat * rad, pitch * rad, bearing * rad];
  const out: V3 = [
    Math.sin(l) * Math.cos(f),
    Math.sin(f),
    Math.cos(l) * Math.cos(f),
  ];
  const east: V3 = [Math.cos(l), 0, -Math.sin(l)];
  const north: V3 = [
    -Math.sin(l) * Math.sin(f),
    Math.cos(f),
    -Math.cos(l) * Math.sin(f),
  ];
  const ahead = add(scaled(north, Math.cos(b)), east, Math.sin(b));
  return {
    right: add(scaled(east, Math.cos(b)), north, -Math.sin(b)),
    up: add(scaled(ahead, Math.cos(p)), out, Math.sin(p)),
    forward: add(scaled(out, -Math.cos(p)), ahead, Math.sin(p)),
  };
}

// The bright band crosses the sky above the opening view. The sky turns about
// the band's own pole, so stars stream along it and it never leaves.
const home = camera({ lng: -96.5, lat: 34.5, pitch: 44, bearing: 0 });
const aim = unit(add(home.forward, home.up, Math.tan(12 * rad)));
export const pole = unit(
  cross(
    aim,
    add(scaled(home.right, Math.cos(20 * rad)), home.up, Math.sin(20 * rad)),
  ),
);
const across = unit(cross(pole, aim));

export function turn(v: V3, angle: number): V3 {
  const c = Math.cos(angle);
  return add(
    add(scaled(v, c), cross(pole, v), Math.sin(angle)),
    pole,
    dot(pole, v) * (1 - c),
  );
}

/** Repeatable noise, so the sky is the same on every visit. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const stride = 11;
const tints: V3[] = [
  [1, 1, 1],
  [0.72, 0.84, 1],
  [0.85, 0.92, 1],
  [1, 0.9, 0.74],
  [1, 0.78, 0.62],
];
const glows: V3[] = [
  [0.3, 0.42, 0.78],
  [0.46, 0.34, 0.72],
  [0.2, 0.52, 0.6],
  [0.62, 0.42, 0.4],
];
/** Per item: direction, tint, radius in pixels, strength, phase, rate, haze. */
export function sky(stars = 9000, dust = 9000, haze = 260) {
  const next = random(11);
  const bell = () => next() + next() + next() - 1.5;
  const band = (width: number) => {
    const a = next() * 2 * Math.PI,
      ring = add(scaled(aim, Math.cos(a)), across, Math.sin(a));
    return unit(add(ring, pole, bell() * width));
  };
  const all = new Float32Array((stars + dust + haze) * stride);
  for (let i = 0; i < stars + dust + haze; i++) {
    const soft = i < haze,
      faint = !soft && i < haze + dust;
    const z = next() * 2 - 1,
      a = next() * 2 * Math.PI,
      flat = Math.sqrt(1 - z * z);
    const way: V3 =
      soft || faint
        ? band(soft ? 0.12 : 0.2)
        : [flat * Math.cos(a), z, flat * Math.sin(a)];
    // Few stars are bright and most are dim.
    const shine = next() ** 7;
    const tint = soft
      ? glows[Math.floor(next() * glows.length)]
      : tints[Math.floor(next() * tints.length)];
    all.set(
      [
        ...way,
        ...tint,
        soft ? 90 + next() * 170 : faint ? 1 : 1.5 + shine * 5,
        soft
          ? 0.05 + next() * 0.06
          : faint
            ? 0.12 + next() * 0.3
            : 0.4 + 0.6 * Math.sqrt(shine) + next() * 0.15,
        next() * 2 * Math.PI,
        // Whole turns in each loop keep the twinkle seamless.
        Math.floor(12 + next() * 60),
        soft ? 1 : 0,
      ],
      i * stride,
    );
  }
  return all;
}

export const loop = 240;
const slot = 6;
/** The shooting star at a time in seconds, in clip space, or none. */
export function meteor(seconds: number) {
  const t = ((seconds % loop) + loop) % loop,
    turnOf = Math.floor(t / slot),
    next = random(turnOf + 77);
  const start = 1 + next() * 3,
    lasts = 0.7 + next() * 0.7,
    part = (t - turnOf * slot - start) / lasts;
  if (part < 0 || part > 1) return;
  const side = next() < 0.5 ? -1 : 1,
    angle = (18 + next() * 28) * rad,
    from = [side * (next() * 1.1 - 0.9), 0.55 + next() * 0.45],
    reach = 0.5 + next() * 0.5;
  const step = [side * Math.cos(angle), -Math.sin(angle)];
  return {
    head: [from[0] + step[0] * reach * part, from[1] + step[1] * reach * part],
    step,
    tail: 0.28 * Math.min(1, part * 3),
    strength: Math.sin(Math.PI * part),
  };
}

const starVertex = `#version 300 es
in vec2 corner; in vec3 way; in vec3 tint; in vec4 look; in float haze;
uniform mat3 view; uniform vec2 lens; uniform vec2 pixel; uniform float time; uniform float still;
out vec2 at; out vec3 light; out float soft; out float big;
void main() {
  vec3 p = vec3(dot(way, view[0]), dot(way, view[1]), dot(way, view[2]));
  float wave = sin(time * look.w + look.z);
  float glow = look.y * (haze > .5 ? 1. : 1. - (1. - still) * (.28 + .28 * wave));
  at = corner; light = tint * glow; soft = haze; big = smoothstep(3.6, 6., look.x);
  float reach = look.x * (haze > .5 ? 1. : 1.6 + big * 1.6);
  gl_Position = p.z < .1 ? vec4(2., 2., 2., 1.)
    : vec4(p.xy / p.z * lens + corner * reach * pixel, 0., 1.);
}`;
const starFragment = `#version 300 es
precision highp float;
in vec2 at; in vec3 light; in float soft; in float big; out vec4 color;
void main() {
  float d = length(at);
  if (d > 1.) discard;
  float round = exp(-d * d * (5. + big * 14.));
  float rays = big * .5 * (exp(-abs(at.x) * 34.) + exp(-abs(at.y) * 34.)) * (1. - d) * (1. - d);
  float cloud = (1. - d * d) * (1. - d * d);
  vec3 c = min(light * (soft > .5 ? cloud : round + rays), 1.);
  color = vec4(c, max(c.r, max(c.g, c.b)));
}`;
const trailVertex = `#version 300 es
in vec2 corner;
uniform vec2 head; uniform vec2 step_; uniform float tail; uniform vec2 pixel;
out vec2 at;
void main() {
  at = vec2(corner.x * .5 + .5, corner.y);
  vec2 along = normalize(step_ / pixel), side = vec2(-along.y, along.x);
  gl_Position = vec4(head - step_ * tail * at.x + side * corner.y * 1.8 * pixel, 0., 1.);
}`;
const trailFragment = `#version 300 es
precision highp float;
in vec2 at; uniform float strength; out vec4 color;
void main() {
  float a = pow(1. - at.x, 2.2) * (1. - at.y * at.y) * strength;
  color = vec4(vec3(.82, .92, 1.) * a, a);
}`;

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const p = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.bindAttribLocation(p, 0, "corner");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(gl.getProgramInfoLog(p) ?? "Sky shader failed");
  return p;
}

/**
 * Draw a decorative sky behind the map and return a function that removes it.
 * Without WebGL 2 the plain dark background stays.
 */
export function openSpace(map: MapView, still: boolean) {
  const canvas = document.createElement("canvas");
  canvas.className = "space";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return () => {};
  const box = map.getContainer();
  const stars = program(gl, starVertex, starFragment),
    trail = program(gl, trailVertex, trailFragment);
  const items = sky(),
    count = items.length / stride;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, items, gl.STATIC_DRAW);
  let offset = 0;
  for (const [name, size] of [
    ["way", 3],
    ["tint", 3],
    ["look", 4],
    ["haze", 1],
  ] as const) {
    const at = gl.getAttribLocation(stars, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(at, 1);
    offset += size;
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  const u = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);
  const at = {
    view: u(stars, "view"),
    lens: u(stars, "lens"),
    pixel: u(stars, "pixel"),
    time: u(stars, "time"),
    still: u(stars, "still"),
    head: u(trail, "head"),
    step: u(trail, "step_"),
    tail: u(trail, "tail"),
    thin: u(trail, "pixel"),
    strength: u(trail, "strength"),
  };
  box.prepend(canvas);

  function draw(seconds: number) {
    const width = box.clientWidth,
      height = box.clientHeight,
      ratio = Math.min(devicePixelRatio, 2);
    if (!width || !height) return;
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl!.viewport(0, 0, w, h);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    const { lng, lat } = map.getCenter();
    const eye = camera({
      lng,
      lat,
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    });
    // One full turn of the sky takes ten loops, about forty minutes.
    const angle = (seconds / (loop * 10)) * 2 * Math.PI,
      lens = 1 / Math.tan((map.getVerticalFieldOfView() * rad) / 2);
    gl!.useProgram(stars);
    gl!.uniformMatrix3fv(
      at.view,
      false,
      [eye.right, eye.up, eye.forward].flatMap((v) => turn(v, -angle)),
    );
    gl!.uniform2f(at.lens, (lens * height) / width, lens);
    gl!.uniform2f(at.pixel, 2 / width, 2 / height);
    gl!.uniform1f(at.time, ((seconds % loop) / loop) * 2 * Math.PI);
    gl!.uniform1f(at.still, still ? 1 : 0);
    gl!.drawArraysInstanced(gl!.TRIANGLE_STRIP, 0, 4, count);
    const streak = still ? undefined : meteor(seconds);
    if (!streak) return;
    gl!.useProgram(trail);
    gl!.uniform2f(at.head, streak.head[0], streak.head[1]);
    gl!.uniform2f(at.step, streak.step[0], streak.step[1]);
    gl!.uniform1f(at.tail, streak.tail);
    gl!.uniform2f(at.thin, 2 / width, 2 / height);
    gl!.uniform1f(at.strength, streak.strength);
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
  }

  let frame = 0,
    last = 0;
  const redraw = () => draw(0);
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    // Half rate is smooth enough for a slow sky. Follow the map while it moves,
    // and rest once the ground fills the view.
    if (map.getZoom() > 9 || (now - last < 30 && !map.isMoving())) return;
    last = now;
    draw(now / 1000);
  };
  if (still) {
    map.on("move", redraw);
    map.on("resize", redraw);
    redraw();
  } else frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    map.off("move", redraw);
    map.off("resize", redraw);
    canvas.remove();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
