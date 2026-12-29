import test from "node:test";
import assert from "node:assert/strict";
import { combine, hourly, csv, HOUR } from "../web/history.ts";
const t = 500000 * HOUR;
const target = (end, v) => ({
  end,
  models: { chronos: { total: v } },
  iso: { total: null },
});
const first = {
  issued: t - 2 * HOUR,
  cutoff: t - 3 * HOUR,
  targets: [target(t - HOUR + 1000, 3), target(t, 4)],
};
const second = {
  issued: t - HOUR - 10,
  cutoff: t - 2 * HOUR,
  targets: [target(t, 7)],
};
const source = {
  timeline: { issues: [second, first], observations: { [t]: { total: 0 } } },
};
test("Latest eligible vintage wins regardless of source order. Horizons stay separate", () => {
  const latest = hourly(source, "total", 0).get(t);
  assert.equal(latest.values.chronos, 7);
  assert.equal(latest.values.actual, 0);
  assert.equal(hourly(source, "total", 2).get(t).values.chronos, 4);
  assert.equal(hourly(source, "total", 3).get(t).values.chronos, undefined);
  assert.equal(latest.values.iso, undefined);
});
test("Reject late forecasts, missing inputs and partial market totals", () => {
  const late = hourly(
    {
      timeline: {
        ...source.timeline,
        issues: [{ ...second, issued: t - HOUR }],
      },
    },
    "total",
    0,
  );
  assert.equal(late.get(t).values.chronos, undefined);
  const m = hourly(source, "total", 0);
  assert.deepEqual(combine([m, new Map()], 24), []);
  assert.equal(combine([m, late], 24).at(-1).values.chronos, undefined);
  assert.equal(
    combine([m, hourly(source, "total", 2)], 24).at(-1).values.chronos,
    undefined,
  );
  assert.equal(combine(Array(7).fill(m), 24).at(-1).values.chronos, 49);
});
test("CSV retains signed errors, missing outcomes and timestamps", () => {
  const rows = [
    { end: t, values: { actual: 5, weather: 2 } },
    { end: t + HOUR, values: { weather: 8 } },
  ];
  const lines = csv(rows, "miso", "total", ["actual", "weather"]).split("\r\n");
  assert.match(lines[1], /,5,2,-3$/);
  assert.match(csv(rows, "caiso-5m", "total", ["actual"]), /California ISO/);
  assert.match(lines[2], /,,8,$/);
  assert.match(lines[2], /Z,/);
});
