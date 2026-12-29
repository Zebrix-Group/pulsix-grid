import test from "node:test";
import assert from "node:assert/strict";
import { sun, daylight } from "../web/scene/sun.ts";
import { Elevation } from "../web/scene/terrain.ts";
import { index, near, spec, span, towers } from "../web/scene/structures.ts";
import {
  beam,
  columnPixels,
  kind,
  pickColumn,
  share,
} from "../web/scene/plants.ts";

const close = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test("sun follows Texas noon, afternoon and night", () => {
  // Solar noon near 97.7°W on the June solstice is about 18:33 UTC.
  const noon = sun(Date.UTC(2026, 5, 21, 18, 33), -97.7, 30.3);
  close(noon.elevation, 83.1, 1);
  const winter = sun(Date.UTC(2026, 11, 21, 18, 29), -97.7, 30.3);
  close(winter.elevation, 36.3, 1);
  close(winter.azimuth, 180, 3);
  assert.ok(sun(Date.UTC(2026, 5, 21, 23), -97.7, 30.3).azimuth > 250);
  assert.equal(daylight(sun(Date.UTC(2026, 5, 21, 7), -97.7, 30.3)), 0);
  assert.equal(daylight(noon), 1);
});

test("elevation samples between cells, clamps the frame and rejects a changed file", () => {
  const rgba = (values) =>
    new Uint8ClampedArray(
      values.flatMap((h) => [(h + 32768) >> 8, (h + 32768) & 255, 0, 255]),
    );
  const e = new Elevation(
    rgba([0, 100, 200, 300]),
    2,
    2,
    { x: 0, y: 0, z: 0 },
    2,
  );
  close(e.at(0, 0), 150, 0.01);
  close(e.at(-179.9, 84.9), 0, 1);
  close(e.at(179.9, -84.9), 300, 1);
  assert.throws(() => new Elevation(rgba([0]), 2, 2, { x: 0, y: 0, z: 0 }, 2));
});

const line = (ref, kv, coordinates) => ({
  type: "Feature",
  properties: { ref, kv },
  geometry: { type: "LineString", coordinates },
});

test("structure size follows voltage and unknown voltage stays small", () => {
  assert.equal(spec(345).form, "lattice");
  assert.ok(spec(345).height > spec(138).height);
  assert.ok(spec(138).height > spec(69).height);
  assert.deepEqual(spec(null), spec(12));
  assert.equal(spec(undefined).form, "steel");
});

test("nearby structures use mapped vertices once, facing along the line", () => {
  const lines = [
    line("way/1", 345, [
      [-100, 30],
      [-100, 30.003],
      [-100, 30.006],
    ]),
    line("way/2", 138, [
      [-100, 30.003],
      [-99.997, 30.003],
    ]),
    line("way/3", 345, [
      [-90, 30],
      [-90, 30.003],
    ]),
  ];
  const found = near(index(lines), lines, [-100, 30.003], 2000);
  assert.deepEqual(found, [0, 1]);
  const list = towers(lines, found, [-100, 30.003], 2000, 100);
  assert.equal(list.length, 4);
  const shared = list.filter((t) => t.lng === -100 && t.lat === 30.003);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].kv, 345);
  close(Math.abs(Math.cos(shared[0].bearing)), 1, 0.01);
});

test("points inside a substation are not line structures", () => {
  const path = [
    [-100, 30],
    [-100, 30.003],
    [-100, 30.0031],
    [-100, 30.0032],
  ];
  const list = towers([line("way/1", 345, path)], [0], [-100, 30], 9000, 10);
  assert.deepEqual(
    list.map((t) => t.yard),
    [false, false, true, true],
  );
});

test("the frame edge eases to low ground without moving the interior", () => {
  const side = 8;
  const rgba = new Uint8ClampedArray(side * side * 4);
  for (let i = 0; i < side * side; i++) rgba.set([128, 200, 0, 255], i * 4);
  const e = new Elevation(rgba, side, side, { x: 0, y: 0, z: 2 }, 2);
  const tile = e.tile(0, 0, 0, 16);
  const at = (x, y) => {
    const k = 4 * (y * 16 + x);
    return tile[k] * 256 + tile[k + 1] + tile[k + 2] / 256 - 32768;
  };
  close(at(8, 8), 200, 0.1);
  assert.ok(at(0, 8) < 70);
});

test("structure count is capped nearest first", () => {
  const path = Array.from({ length: 50 }, (_, i) => [-100 + i * 0.003, 30]);
  const list = towers([line("way/1", 345, path)], [0], [-100, 30], 90000, 10);
  assert.equal(list.length, 10);
  assert.ok(list.every((t) => t.lng < -99.96));
});

test("wire touches both supports and sags between them", () => {
  const p = span([0, 0, 40], [300, 0, 60], 10, 8);
  assert.equal(p.length, 9);
  assert.deepEqual(p[0], [0, 0, 40]);
  assert.deepEqual(p.at(-1), [300, 0, 60]);
  close(p[4][2], 40, 0.001);
});

test("plants classify by technology and a hybrid keeps its first listed one", () => {
  assert.equal(kind(["Onshore Wind Turbine"]), "wind");
  assert.equal(kind(["Batteries", "Solar Photovoltaic"]), "battery");
  assert.equal(kind(["Conventional Steam Coal"]), "coal");
  assert.equal(kind(["Natural Gas Fired Combined Cycle"]), "gas");
  assert.equal(kind(["Conventional Hydroelectric"]), "hydro");
  assert.equal(kind(["Nuclear"]), "nuclear");
  assert.equal(kind(["Something new"]), "other");
  assert.equal(kind(undefined), "other");
  // MapLibre returns nested properties as JSON text.
  assert.equal(kind('["Nuclear"]'), "nuclear");
});

test("columns are linear in MW", () => {
  close(columnPixels(2000) / columnPixels(1000), 2, 0.001);
  assert.equal(columnPixels(0), 0);
  assert.equal(columnPixels(NaN), 0);
});

test("price beams separate missing, negative and extreme prices", () => {
  assert.equal(beam(null), null);
  assert.equal(beam(undefined), null);
  assert.ok(beam(-20).pixels > 0);
  assert.notEqual(beam(-20).color, beam(20).color);
  assert.equal(beam(5000).pixels, beam(9000).pixels);
  assert.ok(beam(80).pixels > beam(30).pixels);
});

test("system share needs a matching reading", () => {
  const rows = [
    [0, [10, 0]],
    [300000, [20, 5]],
    [600000, [40, 10]],
  ];
  assert.equal(share(rows, 600000, 0), 1);
  assert.equal(share(rows, 300000, 1), 0.5);
  assert.equal(share(rows, 9e6, 0), null);
  assert.equal(share(undefined, 0, 0), null);
});

test("picking a column prefers the closest one and ignores misses", () => {
  const columns = [
    { ref: "a", base: [100, 200], top: [100, 100] },
    { ref: "b", base: [108, 200], top: [108, 150] },
  ];
  assert.equal(pickColumn(columns, [101, 120], 6)?.ref, "a");
  assert.equal(pickColumn(columns, [108, 170], 6)?.ref, "b");
  assert.equal(pickColumn(columns, [300, 120], 6), undefined);
});
