import test from "node:test";
import assert from "node:assert/strict";
import { usage, parsePortfolio, intervalTime } from "../web/meter.ts";
test("coincident campus peak and distinct estimated slots", () => {
  const d = {
    channels: [
      { kwh: [0, 2], estimated: [0] },
      { kwh: [3, 0], estimated: [0] },
    ],
  };
  assert.equal(usage(d).peak, 12);
  assert.equal(usage(d).kwh, 5);
  assert.equal(usage(d).estimated.size, 1);
  assert.equal(usage(d, 0).peak, 8);
});
test("Central time fall-back hour, missing slots and duplicate keys", () => {
  const day = {
    date: "2026-11-01",
    start: Date.parse("2026-11-01T05:00:00Z"),
    channels: [{ kwh: Array(100).fill(1), estimated: [] }],
  };
  const doc = {
    site: {
      key: "one",
      name: "site",
      origin: { longitude: -97, latitude: 30 },
      footprints: [
        {
          height: 3,
          ring: [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
        },
      ],
    },
    meter: {
      days: [day],
      scope: "Home",
      source: "test",
      geometryNote: "test",
      zoom: 17,
    },
  };
  const run = (sites = [doc]) => parsePortfolio({ version: 1, sites });
  assert.equal(run()[0].meter.days[0].channels[0].kwh.length, 100);
  assert.notEqual(intervalTime(day, 4), intervalTime(day, 8));
  assert.throws(() => run([doc, doc]));
  day.channels[0].kwh.pop();
  assert.throws(() => run());
});
