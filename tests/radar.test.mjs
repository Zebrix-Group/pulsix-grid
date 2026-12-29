import assert from "node:assert/strict";
import test from "node:test";
import {
  daylight,
  exposure,
  farms,
  height,
  motion,
  outlook,
  step,
  strong,
  width,
} from "../web/radar.ts";
import {
  areas,
  decode,
  grids,
  level,
  spread,
  unfilter,
} from "../web/radarScan.ts";
import { ramp } from "../web/radarLayer.ts";
import { deflateSync } from "node:zlib";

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
// A full-size scan holding dBZ × 10 at chosen display pixels.
function rows(values) {
  const out = new Uint8Array(14001 * 3500);
  for (const [x, y, dbz] of values) {
    const k = (y + 500) * 14001 + 1 + 2 * (x + 400),
      v = Math.round(dbz * 10) + 9990;
    out[k] = v >> 8;
    out[k + 1] = v & 255;
  }
  return out;
}
test("scans keep the strongest return per analysis cell and full display detail", () => {
  const { cells, echo } = grids(
    rows([
      [3, 3, 35],
      [2, 2, 34.9],
      [0, 4, 9],
      [5999, 2599, 78],
      [700, 700, -12],
    ]),
  );
  assert.equal(cells[0], strong);
  assert.equal(cells[width], 8);
  assert.equal(cells[1], 0);
  assert.equal(cells.at(-1), 22);
  // Weak clutter counts as a reading but draws nothing.
  assert.equal(cells[175 * width + 175], 4);
  assert.deepEqual([...echo.index], [0, 1559]);
  const grid = spread(echo, new Uint8Array(6000 * 2600).fill(9));
  assert.equal(grid[3 * 6000 + 3], level(35));
  assert.equal(grid.at(-1), level(78));
  assert.equal(grid[700 * 6000 + 700], 0);
  assert.throws(() => grids(new Uint8Array(4)));
  assert.throws(() => grids(rows([[1, 1, 120]])));
});
test("every PNG row filter restores the same samples", () => {
  const image = Uint8Array.from({ length: 40 }, (_, i) => (i * 37) % 251);
  for (let kind = 0; kind < 5; kind++) {
    const packed = [];
    for (let y = 0; y < 5; y++) {
      packed.push(kind);
      for (let i = 0; i < 8; i++) {
        const at = (j, n) => (j < 0 || n < 0 ? 0 : image[j * 8 + n]);
        const a = at(y, i - 2),
          b = at(y - 1, i),
          c = at(y - 1, i - 2),
          p = a + b - c;
        const near = [a, b, c].sort(
          (m, n) => Math.abs(p - m) - Math.abs(p - n),
        )[0];
        const guess = [0, a, b, (a + b) >> 1, near][kind];
        packed.push((at(y, i) - guess) & 255);
      }
    }
    const out = Uint8Array.from(packed);
    unfilter(out, 8, 5);
    assert.deepEqual(
      [...out].filter((_, i) => i % 9),
      [...image],
    );
  }
});
test("a served scan reports its own measurement time", async () => {
  const body = Buffer.concat([
    Buffer.from("MRMS"),
    Buffer.from([0x6a, 0, 0, 0]),
    deflateSync(rows([[3, 3, 40]])),
  ]);
  const frame = await decode(new Uint8Array(body).buffer);
  assert.equal(frame.at, 0x6a000000 * 1000);
  assert.equal(frame.cells[0], 15);
  await assert.rejects(decode(new ArrayBuffer(12)));
});
test("radar colors are clear below 5 dBZ and grow more opaque", () => {
  const colors = ramp();
  assert.equal(colors[4 * level(4) + 3], 0);
  let last = 0;
  for (let v = 0; v < 256; v++) {
    assert.ok(colors[4 * v + 3] >= last);
    last = colors[4 * v + 3];
  }
  assert.equal(last, 255);
});
test("site indexing uses the radar grid and solar capacity only", () => {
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
test("Alaska and Hawaii scans keep their own grids", () => {
  for (const [id, x, y] of [
    ["alaska", 4999, 2199],
    ["hawaii", 1230, 940],
  ]) {
    const area = areas[id],
      stride = area.width * 2 + 1;
    const out = new Uint8Array(stride * area.height);
    out[y * stride + 1 + 2 * x] = 10340 >> 8;
    out[y * stride + 2 + 2 * x] = 10340 & 255;
    const { echo } = grids(out, area);
    const full = spread(
      echo,
      new Uint8Array(area.width * area.height),
      area.width,
    );
    assert.equal(full[y * area.width + x], level(35));
    assert.equal(full.filter(Boolean).length, 1);
    // A scan of another area must not decode as this one.
    assert.throws(() => grids(out, areas.conus), /size/);
  }
});
