import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hour,
  future,
  net,
  largestRamp,
  risk,
  forecastLayer,
  exposure,
} from "../web/forecast.ts";
const now = Date.parse("2026-05-04T06:00:00Z");
const hours = Array.from({ length: 25 }, (_, i) => ({
  end: now + (i + 1) * hour,
  demand: 40000,
  wind: 20000,
  solar: 0,
}));
const site = {
  name: "Test",
  coordinates: [-98, 30],
  updated: now,
  windGust: [100, 0],
  windSpeed: [16.09344],
  skyCover: [0],
  temperature: [0],
  probabilityOfThunder: [0, null],
};
const d = {
  hours,
  sites: [site],
  checked: now,
  demandUpdated: now,
  renewablesUpdated: now,
};
test("the next 24 hour ends roll forward with the clock", () => {
  assert.equal(future(d, now).length, 24);
  const rows = future({ ...d, checked: now + hour }, now + hour);
  assert.equal(rows.length, 24);
  assert.equal(rows[0].end, now + 2 * hour);
  assert.equal(rows.at(-1).end, now + 25 * hour);
  assert.deepEqual(future(d, now + hour), []);
  assert.deepEqual(future({ ...d, error: true }, now), []);
});
test("independent publication windows and missing net load", () => {
  assert.equal(net(hours[0]), 20000);
  const h = future({ ...d, demandUpdated: now - 2 * hour }, now)[0];
  assert.equal(h.solar, 0);
  assert.equal(net(h), null);
  const old = future({ ...d, renewablesUpdated: now - 4 * hour }, now)[0];
  assert.equal(old.demand, 40000);
  assert.equal(old.wind, null);
  assert.equal(old.solar, null);
});
test("ramps use adjacent valid intervals", () => {
  const high = { ...hours[1], wind: 12000 };
  assert.deepEqual(largestRamp([hours[0], high]), { end: high.end, mw: 8000 });
  assert.equal(largestRamp([{ ...hours[0], solar: null }, high]), undefined);
  assert.equal(
    largestRamp([hours[0], { ...high, end: hours[2].end }]),
    undefined,
  );
});
test("risk respects thresholds and missing values", () => {
  assert.equal(risk(0, 0), 1);
  assert.equal(risk(40, 0), 2);
  assert.equal(risk(20, 30), 2);
  assert.equal(risk(40, 50), 3);
  assert.equal(risk(58, 0), 3);
  assert.equal(risk(null, 0), 0);
  assert.equal(risk(0, null), 0);
});
test("sample weather at selected time and count only nearby mapped stations", () => {
  const points = [
    [-98, 30],
    [-96, 30],
  ].map((coordinates) => ({ geometry: { type: "Point", coordinates } }));
  const counts = exposure(d.sites, points);
  const f = forecastLayer(d, hours[0].end, counts, now).features[0];
  assert.equal(f.temp, 32);
  assert.equal(f.value, 3);
  assert.equal(f.substations, 1);
  assert.equal(Math.round(f.wind), 10);
  assert.equal(
    forecastLayer(d, hours[1].end, counts, now).features[0].value,
    0,
  );
  assert.deepEqual(
    forecastLayer(d, hours[0].end, counts, now + 19 * hour).features,
    [],
  );
});
