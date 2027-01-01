import test from "node:test";
import assert from "node:assert/strict";
import {
  home,
  inSight,
  limits,
  onSphere,
  paint,
  pan3,
  path3,
  toPlace,
  toScreen,
  view3,
  zoom3,
} from "../web/sphere.ts";

const wide = { w: 1300, h: 640 },
  phone = { w: 390, h: 520 };
const cam = { ...home, zoom: 1 };
const near = (a, b, by = 1e-6) =>
  assert.ok(Math.abs(a - b) <= by, `${a} ≠ ${b}`);

test("the camera's place is in the middle and the far side is hidden", () => {
  const v = view3(cam, wide);
  const [x, y, depth] = toScreen(v, onSphere([home.lng, home.lat]));
  near(x, 650);
  near(y, 640 * 0.56);
  assert.ok(depth > 0);
  assert.ok(toScreen(v, onSphere([83.5, -34.5]))[2] < 0);
});
test("the Lower 48 fit across a computer and a phone", () => {
  for (const size of [wide, phone]) {
    const v = view3(cam, size);
    for (const c of [
      [-124.7, 48.4],
      [-67, 44.8],
      [-117.1, 32.5],
      [-80.1, 25.1],
    ]) {
      const [x, y, depth] = toScreen(v, onSphere(c));
      assert.ok(depth > 0);
      assert.ok(x > -12 && x < size.w + 12, `${c} at ${x}`);
      assert.ok(y > 0 && y < size.h, `${c} at ${y}`);
    }
  }
});
test("columns rise up the screen", () => {
  const v = view3(cam, wide),
    p = onSphere([-96.5, 34.5]);
  const [x0, y0] = toScreen(v, p),
    [x1, y1] = toScreen(v, p, 100);
  near(x0, x1);
  assert.ok(y0 - y1 > 70 && y0 - y1 < 90);
});
test("a pixel gives back its place, and sky gives none", () => {
  const v = view3(cam, wide);
  const [x, y] = toScreen(v, onSphere([-122.3, 47.6]));
  const found = toPlace(v, x, y);
  near(found.lng, -122.3);
  near(found.lat, 47.6);
  assert.equal(toPlace(view3({ ...home, zoom: 0.2 }, wide), 2, 2), undefined);
});
test("dragging follows the pointer and wraps past 180 degrees", () => {
  const moved = pan3(cam, wide, 100, 0);
  const [x] = toScreen(view3(moved, wide), onSphere([home.lng, home.lat]));
  near(x, 750, 4);
  const around = pan3({ lng: 179.9, lat: 10, zoom: 1 }, wide, -100, 0);
  assert.ok(around.lng < -170);
  assert.ok(pan3(cam, wide, 0, 1e6).lat <= 80);
});
test("zooming keeps the place under the pointer and stays in limits", () => {
  const at = [400, 300];
  const before = toPlace(view3(cam, wide), ...at);
  const after = toPlace(view3(zoom3(cam, wide, 1.2, at), wide), ...at);
  near(before.lng, after.lng, 0.5);
  near(before.lat, after.lat, 0.5);
  assert.equal(zoom3(cam, wide, 1e9).zoom, limits.near);
  assert.equal(zoom3(cam, wide, 1e-9).zoom, limits.far);
});
test("lines keep their ends when simplified, and hide behind the globe", () => {
  const line = Array.from({ length: 101 }, (_, i) => [-100 + i / 100, 35]);
  const full = path3(line),
    rough = path3(line, 0.005);
  assert.equal(full.at.length, 303);
  assert.ok(rough.at.length < 24);
  assert.deepEqual(rough.at.slice(0, 3), full.at.slice(0, 3));
  assert.deepEqual(rough.at.slice(-3), full.at.slice(-3));
  const v = view3(cam, wide);
  assert.ok(inSight(v, full, wide));
  assert.ok(
    !inSight(
      v,
      path3([
        [80, -30],
        [81, -30],
      ]),
      wide,
    ),
  );
});
test("the sphere takes its color from the finest photo, and sky stays clear", () => {
  const size = { w: 200, h: 200 },
    v = view3({ lng: 0, lat: 0, zoom: limits.far * 3 }, size);
  const world = {
    z: 0,
    x: 0,
    y: 0,
    w: 256,
    h: 256,
    pixels: new Uint32Array(256 * 256).fill(0xff0000ff),
  };
  const detail = { ...world, z: 1, pixels: world.pixels.map(() => 0xffff0000) };
  const out = new Uint32Array(200 * 200);
  paint(out, 200, 200, 1, v, [world, detail]);
  assert.equal(out[0], 0);
  const at = (x, y) => out[y * 200 + x];
  // Detail covers the north west quarter only.
  assert.ok((at(95, 90) >>> 16) & 255);
  assert.equal(at(95, 90) & 255, 0);
  assert.ok(at(105, 110) & 255);
  assert.equal((at(105, 110) >>> 16) & 255, 0);
});

test("photos blend up close, and the pole has no gap", () => {
  const size = { w: 200, h: 200 };
  const stripes = {
    z: 0,
    x: 0,
    y: 0,
    w: 256,
    h: 256,
    pixels: Uint32Array.from({ length: 65536 }, (_, i) =>
      i % 2 ? 0xff0000ff : 0xff000000,
    ),
  };
  const reds = (smooth) => {
    const out = new Uint32Array(40000);
    paint(
      out,
      200,
      200,
      1,
      view3({ lng: 0, lat: 0, zoom: 20 }, size),
      [stripes],
      smooth,
    );
    return new Set(out.map((c) => c & 255)).size;
  };
  assert.ok(reds(true) > reds(false) + 20);
  const out = new Uint32Array(40000),
    v = view3({ lng: 0, lat: 80, zoom: 0.3 }, size);
  paint(out, 200, 200, 1, v, [
    { ...stripes, pixels: stripes.pixels.map(() => 0xff0000ff) },
  ]);
  const [x, y] = toScreen(v, [0, 0, 1]);
  assert.ok(out[(y | 0) * 200 + (x | 0)] & 255);
});
