import { test } from "node:test";
import assert from "node:assert/strict";
import {
  indexSpans,
  traceLines,
  nearest,
  stateAt,
  exposure,
} from "../web/trace.ts";
function point(x, y = 0) {
  return { geometry: { type: "Point", coordinates: [x, y] }, properties: {} };
}
function line(x, y, kv = 138) {
  return {
    geometry: {
      type: "LineString",
      coordinates: [
        [x, 0],
        [y, 0],
      ],
    },
    properties: { kv },
  };
}
const run = (lines, plants = []) =>
  traceLines(point(0), indexSpans(lines), plants);
test("follow equal-voltage spans at exact endpoints in either orientation", () => {
  const rows = run(
    [line(0.002, 0.1), line(0.2, 0.1), line(0.2, 0.3)],
    [point(0.301)],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lines.length, 3);
  assert.deepEqual(rows[0].coords, [
    [0.002, 0],
    [0.1, 0],
    [0.2, 0],
    [0.3, 0],
  ]);
  assert.ok(rows[0].plant.km > 0.1 && rows[0].plant.km < 0.12);
});
test("gaps, crossings and voltage changes do not imply continuity", () => {
  for (const other of [
    line(0.1, 0.3, 69),
    line(0.100001, 0.3),
    line(0.05, 0.3),
    line(0.1, 0.3, null),
  ]) {
    const rows = run([line(0, 0.1), other], [point(0.3)]);
    assert.equal(rows[0].lines.length, 1);
    assert.equal(rows[0].plant, undefined);
  }
  assert.equal(run([line(0.004, 0.1)]).length, 0);
  assert.equal(run([line(0, 0.1)], [point(0.11)])[0].plant, undefined);
  assert.equal(nearest([0, 0], [point(0.3)], 25).length, 0);
});
test("alternate branches remain available and long walks stop", () => {
  const rows = run(
    [line(0, 0.1), line(0.1, 0.2), line(0.1, 0.3)],
    [point(0.3)],
  );
  assert.equal(rows.length, 2);
  assert.ok(rows[0].plant);
  assert.equal(
    run(Array.from({ length: 12 }, (_, i) => line(i, i + 1)))[0].lines.length,
    10,
  );
});
const box = [
  [
    [0.03, -0.1],
    [0.04, -0.1],
    [0.04, 0.1],
    [0.03, 0.1],
    [0.03, -0.1],
  ],
];
test("storm overlap checks line interiors, excludes gaps and fails closed for stale data", () => {
  const route = run([line(0, 0.1)])[0];
  const feed = {
    checked: 1000,
    alerts: [
      { id: 1, event: "Warning", sent: 100, expires: 5000, polygons: [box] },
      { id: 2, sent: 500, expires: 5000, polygons: [] },
    ],
  };
  const result = exposure(feed, 1100, [0.1, 0], point(0), route);
  assert.deepEqual(result.hits[0].parts, ["line"]);
  assert.equal(result.unmapped, 1);
  assert.equal(exposure(feed, 1100, [0.1, 0], point(0)).hits.length, 0);
  assert.equal(exposure(feed, 6000, [0.035, 0]).hits.length, 0);
  assert.equal(exposure({ ...feed, error: true }, 1100, [0.035, 0]), undefined);
  assert.equal(exposure(feed, 400000, [0.035, 0]), undefined);
});
test("state detection respects state polygons", () => {
  const borders = [
    {
      properties: { state: "48" },
      geometry: { type: "Polygon", coordinates: box },
    },
  ];
  assert.equal(stateAt({ borders }, [0.035, 0]), "TX");
  assert.equal(stateAt({ borders }, [0, 0]), "");
});
