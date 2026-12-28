import test from "node:test";
import assert from "node:assert/strict";
import {
  usage,
  parsePortfolio,
  intervalTime,
  intervalRows,
} from "../web/meter.ts";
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

test("interval table follows the selected channel, date and Central clock changes", () => {
  const day = {
    date: "2026-11-01",
    start: Date.parse("2026-11-01T05:00:00Z"),
    channels: [0, 1, 2].map((k) => ({
      kwh: Array(100).fill(k),
      estimated: k === 2 ? [8] : [4],
    })),
  };
  const all = intervalRows(day, usage(day));
  const third = intervalRows(day, usage(day, 2));
  assert.equal(all.length, 100);
  assert.equal(all[4].quality, "Estimated");
  assert.equal(all[4].kw, 12);
  assert.deepEqual(third[4], {
    start: intervalTime(day, 4),
    kw: 8,
    kwh: 2,
    quality: "Actual",
  });
  assert.notEqual(third[4].start, third[8].start);
  assert.equal(third[8].quality, "Estimated");
  assert.equal(
    third.reduce((sum, r) => sum + r.kwh, 0),
    usage(day, 2).kwh,
  );
  const spring = {
    date: "2026-03-08",
    start: Date.parse("2026-03-08T06:00:00Z"),
    channels: [{ kwh: Array(92).fill(0), estimated: [] }],
  };
  const rows = intervalRows(spring, usage(spring));
  assert.equal(rows.length, 92);
  assert.match(rows[8].start, /^03:00 /);
  assert.equal(rows[8].kwh, 0);
  assert.equal(rows[8].quality, "Actual");
});
