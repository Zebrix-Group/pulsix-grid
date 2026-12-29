import test from "node:test";
import assert from "node:assert/strict";
import {
  metresPerPixel,
  onSphere,
  project,
  sheet,
} from "../web/globe/projection.ts";
import {
  camera,
  loop,
  meteor,
  pole,
  sky,
  stride,
  turn,
} from "../web/globe/space.ts";
import { capped, prism, sunward } from "../web/globe/layers.ts";
import {
  energy,
  middle,
  owner,
  perMW,
  perTWh,
  plantColumns,
  taller,
  utilityColumns,
} from "../web/globe/columns.ts";

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const view = {
  main: identity,
  fallback: identity,
  transition: 1,
  plane: [0, 0, 1, 0],
  lat: 0,
  width: 200,
  height: 100,
};
const near = (a, b, e = 1e-6) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${a} vs ${b}`));

test("globe axes match MapLibre and hide the far side", () => {
  near(onSphere(0, 0), [0, 0, 1]);
  near(onSphere(90, 0), [1, 0, 0]);
  near(onSphere(0, 90), [0, 1, 0]);
  near(project(view, 0, 0, 0), [100, 50]);
  assert.equal(project(view, 180, 0, 0), null);
  // Halfway through the change to a flat map, a point lies between the two.
  const flat = project({ ...view, transition: 0 }, 0, 0, 0);
  const half = project({ ...view, transition: 0.5 }, 0, 0, 0);
  near(half, [(100 + flat[0]) / 2, (50 + flat[1]) / 2]);
});

test("a sheet covers its square once", () => {
  const { corners, faces } = sheet(3, 2);
  assert.equal(corners.length, 24);
  assert.equal(faces.length, 36);
  let area = 0;
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [
      corners[2 * faces[i + k]],
      corners[2 * faces[i + k] + 1],
    ]);
    area +=
      Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) /
      2;
  }
  assert.ok(Math.abs(area - 1) < 1e-6);
  assert.ok(Math.abs(metresPerPixel(0, 0) - 78271.517) < 0.01);
  assert.equal(prism().length, 6 * 9 * 4);
});

test("night falls opposite the sun", () => {
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const noon = sunward(Date.UTC(2026, 5, 21, 18));
  // 18:00 UTC is midday near 90°W.
  assert.ok(dot(noon, onSphere(-90, 23)) > 0.99);
  assert.ok(dot(noon, onSphere(90, -23)) < -0.99);
  // Boston is dark while California still has light on a December evening.
  const evening = sunward(Date.UTC(2026, 11, 29, 0));
  assert.ok(dot(evening, onSphere(-71, 42)) < -0.3);
  assert.ok(dot(evening, onSphere(-120, 36)) > 0);
});

const square = (x, y) => ({
  name: "",
  state: "",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [x, y],
        [x + 2, y],
        [x + 2, y + 2],
        [x, y + 2],
        [x, y],
      ],
    ],
  },
});
const profile = (mwh, counties = ["1", "2"], type = "Cooperative") => ({
  type,
  counties,
  assets: [],
  sales: mwh.map((v) => ({ mwh: v })),
});
const data = {
  counties: { 1: square(-100, 30), 2: square(-90, 40) },
  profiles: {
    a: profile([3e6, null, 1e6]),
    none: profile([null]),
    zero: profile([0]),
    lost: profile([5e6], ["9"]),
  },
};

test("utility columns use reported energy and never invent it", () => {
  assert.equal(energy(data.profiles.a), 4e6);
  assert.equal(energy(data.profiles.none), null);
  assert.deepEqual(middle(data, data.profiles.a), [-94, 36]);
  assert.equal(middle(data, data.profiles.lost), null);
  const columns = utilityColumns(data, Object.keys(data.profiles));
  assert.deepEqual(
    columns.map((c) => c.ref),
    ["a"],
  );
  assert.ok(Math.abs(columns[0].pixels - 4 * perTWh) < 1e-9);
  assert.equal(owner("Municipal").name, "Municipal");
  assert.equal(owner("Federal").name, "Other public");
});

test("plant columns follow the filters, except for a chosen utility's own", () => {
  const plant = (ref, region, mw, solarMW) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [-100, 30] },
    properties: { ref, region, mw, solarMW },
  });
  const plants = [
    plant("1", "texas", 1000, 0),
    plant("2", "miso", 500, 200),
    plant("3", "miso", null, 0),
  ];
  const color = (r) => (r === "texas" ? "#00ff00" : "#0000ff");
  const all = plantColumns(plants, color, { visible: ["texas", "miso"] });
  assert.deepEqual(
    all.map((c) => c.ref),
    ["1", "2"],
  );
  assert.ok(Math.abs(all[0].pixels - 1000 * perMW) < 1e-9);
  const solar = plantColumns(plants, color, {
    visible: ["texas", "miso"],
    solar: true,
  });
  assert.deepEqual(
    solar.map((c) => [c.ref, c.pixels / perMW]),
    [["2", 200]],
  );
  const owned = plantColumns(plants, color, {
    visible: ["texas"],
    owned: new Set(["2"]),
  });
  assert.deepEqual(
    owned.map((c) => c.color),
    ["#5d7672", "#ffbc4c"],
  );
});

test("the sky follows the camera, turns about its band and repeats", () => {
  const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);
  const eye = camera({ lng: -96, lat: 35, pitch: 44, bearing: 30 });
  for (const v of Object.values(eye)) near([dot(v, v)], [1]);
  near([dot(eye.right, eye.up)], [0]);
  near([dot(eye.up, eye.forward)], [0]);
  // Looking straight down at 0, 0 the view points into the globe.
  const down = camera({ lng: 0, lat: 0, pitch: 0, bearing: 0 });
  near([down.forward[2]], [-1]);
  near([down.right[0]], [1]);
  near([down.up[1]], [1]);
  near(turn(pole, 1), pole);
  const a = sky(20, 20, 5);
  assert.deepEqual(a, sky(20, 20, 5));
  assert.equal(a.length, 45 * stride);
  assert.ok(a.every(Number.isFinite));
});

test("shooting stars are brief, fall, and loop", () => {
  let seen = 0;
  for (let t = 0; t < loop; t += 0.05) {
    const m = meteor(t);
    if (!m) continue;
    seen++;
    assert.ok(m.step[1] < 0 && m.strength >= 0 && m.strength <= 1);
    assert.equal(!!meteor(t + loop * 3 + 1e-9), true);
  }
  assert.ok(seen * 0.05 > 10 && seen * 0.05 < loop / 4);
});

test("night closes over both poles", () => {
  const { corners, faces } = capped(4);
  const ys = [...faces].map((i) => corners[2 * i + 1]);
  assert.equal(Math.min(...ys), -1);
  assert.equal(Math.max(...ys), 2);
  // Each cap triangle joins its pole to one step of the nearest edge.
  for (let i = faces.length - 24; i < faces.length; i += 6) {
    const at = [...faces.slice(i, i + 6)].map((v) => corners[2 * v + 1]);
    assert.deepEqual(at, [-1, 0, 0, 2, 1, 1]);
  }
});

test("plants in Alaska and Hawaii share one taller scale", () => {
  const plant = (ref, lng, lat) => ({
    type: "Feature",
    properties: { ref, mw: 700, region: "other" },
    geometry: { type: "Point", coordinates: [lng, lat] },
  });
  const [ohio, oahu, anchorage, shemya] = plantColumns(
    [
      plant("1", -83, 40),
      plant("2", -158, 21.4),
      plant("3", -150, 61),
      plant("4", 174.1, 52.7),
    ],
    () => "#fff",
    { visible: ["other"] },
  ).map((c) => c.pixels);
  assert.equal(oahu, ohio * taller);
  assert.equal(anchorage, oahu);
  assert.equal(shemya, oahu);
});
