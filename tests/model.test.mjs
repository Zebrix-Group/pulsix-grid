import test from "node:test";
import assert from "node:assert/strict";
import { priceAt, parseTwin, sample } from "../web/model.ts";
test("quarter ending at 01:00 belongs to first hour, gaps stay unknown", () => {
  const series = {
    rt: [[3600000, { West: -1 }]],
    da: [
      [3600000, { West: 2 }],
      [7200000, { West: 8 }],
    ],
  };
  assert.deepEqual(priceAt(series, 3600000, "West"), [-1, 2]);
  assert.deepEqual(priceAt(series, 4500000, "West"), [null, 8]);
  assert.equal(sample([[1, 0]], 5, 2), null);
});
test("campus projection, units and validation", () => {
  const site = {
    name: "Test",
    key: "test",
    origin: { longitude: -98, latitude: 30 },
    footprints: [
      {
        ring: [
          [0, 0],
          [100, 0],
          [0, 100],
        ],
        height: 12,
      },
    ],
  };
  const t = parseTwin({ site, replay: { lanes: { event: { kw: [3, 4] } } } });
  assert.equal(t.geometry.coordinates[0][0].length, 4);
  assert.ok(Math.abs(t.geometry.coordinates[0][0][1][0] + 97.998962) < 0.00001);
  assert.equal(t.lanes.event[1], 4);
  assert.throws(() =>
    parseTwin({ site: { ...site, origin: { longitude: 200, latitude: 30 } } }),
  );
  assert.throws(() => parseTwin({ site: { ...site, footprints: [] } }));
});
test("context references the sibling USD and preserves the simulation span", async () => {
  const { usd } = await import("../web/model.ts");
  const twin = parseTwin({
    site: {
      name: "X",
      key: "x",
      origin: { latitude: 30, longitude: -98 },
      footprints: [
        {
          ring: [
            [0, 0],
            [1, 0],
            [0, 1],
          ],
          height: 4,
        },
      ],
    },
    replay: { lanes: { fixed: { kw: [0, 1, 2] } } },
  });
  const grid = {
    layers: {
      stations: [],
      lines: [
        {
          geometry: {
            type: "LineString",
            coordinates: [
              [-98, 30],
              [-98.001, 30],
              [-95, 30],
            ],
          },
        },
      ],
    },
  };
  const stage = usd(twin, "fixed", grid);
  assert.match(stage, /endTimeCode = 2/);
  assert.ok(stage.includes("@./twin-fixed.usda@"));
  assert.ok(stage.includes("curveVertexCounts = [2]"));
  assert.throws(() => usd(twin, "../../file", grid));
});
