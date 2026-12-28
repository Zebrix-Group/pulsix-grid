import assert from "node:assert/strict";
import test from "node:test";
import {
  daylight,
  exposure,
  farms,
  height,
  motion,
  outlook,
  pool,
  step,
  strong,
  width,
} from "../web/radar.ts";

const t = Date.parse("2026-06-21T18:00:00Z");
const frame = (at) => ({ at, cells: new Uint8Array(width * height) });
function storm(at, shift = 0) {
  const f = frame(at);
  for (let y = 310; y < 314; y++)
    for (let x = 640; x < 644; x++) f.cells[y * width + x + shift] = strong;
  return f;
}
const site = (x) => ({
  name: "PV",
  ref: String(x),
  index: 311 * width + x,
  lon: -100,
  lat: 37.55,
  solarMW: 25,
});
test("N0R max pooling keeps a single strong return and respects row boundaries", () => {
  const source = new Uint8Array(width * height * 16);
  source[3 * 6000 + 3] = strong;
  source[4 * 6000] = 8;
  source[source.length - 1] = 22;
  const a = pool(source);
  assert.equal(a[0], strong);
  assert.equal(a[width], 8);
  assert.equal(a[1], 0);
  assert.equal(a.at(-1), 22);
  assert.throws(() => pool(source.slice(0, 2)));
  source[7] = 23;
  assert.throws(() => pool(source));
});
test("site indexing uses the IEM world file and solar capacity only", () => {
  const plant = {
    geometry: { type: "Point", coordinates: [-100, 38] },
    properties: { solarMW: 20, mw: 70 },
  };
  const sites = farms({
    layers: {
      plants: [
        plant,
        { ...plant, properties: { mw: 50 } },
        { ...plant, properties: { solarMW: 0 } },
      ],
    },
  });
  assert.equal(sites.length, 1);
  assert.equal(sites[0].index, 300 * width + 650);
  assert.equal(sites[0].solarMW, 20);
});
test("translated echo projects east with separate observed, future, and elapsed sites", () => {
  const latest = storm(t, 3);
  const path = outlook([storm(t - 2 * step), latest], t);
  const sites = [site(640), site(645), site(649), site(655), site(656)];
  const hits = exposure(sites, latest, path, true);
  assert.deepEqual(
    hits.map((p) => [p.ref, p.minutes]),
    [
      ["645", 0],
      ["649", 10],
      ["655", 30],
    ],
  );
  assert.equal(hits[1].origin, 311 * width + 646);
  assert.deepEqual(
    exposure(sites, latest, path, true, t + 2 * step).map((p) => p.ref),
    ["645", "655"],
  );
  assert.deepEqual(
    exposure(sites, latest, null, false).map((p) => p.ref),
    ["645"],
  );
});
test("stale scans, missing history, stationary and sparse cells cannot imply travel", () => {
  const latest = storm(t);
  assert.equal(outlook([latest], t), null);
  assert.equal(outlook([storm(t - step), latest], t), null);
  assert.equal(outlook([storm(t - 4 * step), latest], t), null);
  assert.equal(outlook([storm(t - 2 * step), latest], t + 3 * step + 1), null);
  assert.equal(outlook([storm(t - 2 * step), latest], t - 1), null);
  assert.equal(motion(storm(t - 2 * step), latest).tracked, 0);
  const sparse = frame(t);
  sparse.cells[310 * width + 645] = strong;
  assert.equal(motion(storm(t - 2 * step), sparse).tracked, 0);
});
test("night echoes stay visible without implying daylight solar risk", () => {
  const midnight = t + 12 * 3600000,
    night = storm(midnight);
  assert.ok(daylight(t, -100, 38));
  assert.equal(daylight(midnight, -100, 38), false);
  assert.equal(exposure([site(642)], night, null, false)[0].day, false);
  assert.deepEqual(exposure([site(642)], night, null, true), []);
});
