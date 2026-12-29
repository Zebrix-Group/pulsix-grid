import assert from "node:assert/strict";
import test from "node:test";
import { capacity, estimate } from "../web/output.ts";
import { comparison } from "../web/comparison.ts";
import {
  measures,
  middle,
  plantColumns,
  perMW,
  utilityColumns,
} from "../web/globe/columns.ts";

const fuels = {
  asOf: "2026-10",
  plants: {
    1: ["PJM", { NG: 100 }],
    2: ["PJM", { NG: 300, OIL: 50 }],
    3: ["PJM", { BAT: 40 }],
    4: ["PJM", { NUC: 1000 }],
    5: ["TVA", { SUN: 10 }],
    6: ["PJM", { OIL: 10 }],
  },
};
const report = {
  checked: 0,
  error: false,
  hours: [10, 20],
  areas: {
    PJM: { NG: [200, null], BAT: [-5, 10], NUC: [1100, 900], OIL: [null, 6] },
  },
};
const at = (t) => estimate(fuels, capacity(fuels, report), report, t);

test("reported fuel is shared by size and never exceeds nameplate", () => {
  const now = at(10);
  assert.equal(now.get("1").mw, 50);
  assert.deepEqual(now.get("2"), {
    mw: 150,
    of: 300,
    unknown: 50,
    kind: "gas",
  });
  assert.equal(now.get("3").mw, 0);
  assert.equal(now.get("4").mw, 1000);
});

test("a missing report leaves a plant out instead of at zero", () => {
  assert.ok(!at(10).has("5") && !at(10).has("6"));
  assert.ok(!at(20).has("1"));
  assert.equal(at(20).get("2").mw, 5);
  assert.equal(at(30).size, 0);
});

test("a report far above its plants is not shared", () => {
  const areas = { PJM: { ...report.areas.PJM, OIL: [5000, 5000] } };
  const odd = { ...report, areas };
  const made = estimate(fuels, capacity(fuels, odd), odd, 10);
  assert.ok(!made.has("6"));
  assert.equal(made.get("2").unknown, 50);
});

test("pumped storage joins hydro where it has no report", () => {
  const plants = { 1: ["A", { WAT: 100 }], 2: ["A", { PS: 300 }] };
  const day = { ...report, hours: [1], areas: { A: { WAT: [200] } } };
  const run = (d) => {
    const f = { asOf: "", plants };
    return estimate(f, capacity(f, d), d, 1);
  };
  assert.equal(run(day).get("2").mw, 150);
  day.areas.A.PS = [60];
  assert.equal(run(day).get("2").mw, 60);
});

test("output sets the height of a column and size keeps its width", () => {
  const plants = ["1", "5"].map((ref) => ({
    type: "Feature",
    properties: { ref, region: "pjm", mw: 100 },
    geometry: { type: "Point", coordinates: [-80, 40] },
  }));
  const look = { visible: ["pjm"] };
  const [size] = plantColumns(plants, () => "#ffffff", look);
  const made = plantColumns(plants, () => "#ffffff", {
    ...look,
    output: at(10),
  });
  assert.deepEqual(
    made.map((c) => c.ref),
    ["1"],
  );
  assert.equal(made[0].width, size.width);
  assert.ok(Math.abs(made[0].pixels - 50 * perMW) < 1e-9);
});

test("a chosen day keeps hours without a demand report", () => {
  const areas = { national: [[20, 5]], pjm: [[20, 2]] };
  const rows = comparison({ areas }, ["pjm"], [10, 20]);
  assert.deepEqual(
    rows.map((r) => [r.t, r.total, r.sum]),
    [
      [10, null, null],
      [20, 5, 2],
    ],
  );
});

const box = (w, s, e, n) => ({
  type: "Polygon",
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});
const profile = (more) => ({
  name: "A",
  state: "AK",
  type: "Municipal",
  counties: [],
  sales: [],
  programs: [],
  reliability: [],
  ...more,
});

test("Alaska's far islands stay beside Alaska", () => {
  const far = {
    type: "MultiPolygon",
    coordinates: [
      box(172, 51, 180, 53).coordinates,
      box(-180, 51, -170, 53).coordinates,
    ],
  };
  const data = { counties: { "02016": { geometry: far } } };
  assert.deepEqual(middle(data, profile({ counties: ["02016"] })), [-179, 52]);
  const village = profile({ referencePlace: ["Village", -145, 66] });
  assert.deepEqual(middle(data, village), [-145, 66]);
  assert.deepEqual(middle(data, village, box(-150, 60, -148, 62)), [-149, 61]);
  assert.equal(middle(data, profile()), null);
});

test("utility measures leave out what was not reported", () => {
  const sale = { service: "Bundled", mwh: null, customers: 10, rates: [15] };
  const data = {
    counties: {},
    profiles: {
      a: profile({ sales: [sale], referencePlace: ["Town", -100, 40] }),
    },
  };
  const read = (id) => utilityColumns(data, ["a"], id).length;
  assert.deepEqual(Object.keys(measures).map(read), [0, 1, 1, 0, 0]);
  const both = profile({ sales: [sale, { ...sale, rates: [30] }] });
  assert.equal(measures.price.value(both), null);
});
