import test from "node:test";
import assert from "node:assert/strict";
import {
  potential,
  solarScenario,
  priceTrend,
  priceWatch,
} from "../web/impact.ts";
import { motion, step, strong, width, height } from "../web/radar.ts";

const noon = Date.parse("2026-06-21T18:00Z");
const farm = { index: 1, lon: -90, lat: 23.5, solarMW: 100 };
const scan = { at: noon, cells: Uint8Array.of(0, strong) };
const fixed = { footprint: Uint8Array.of(0, 63) };

test("daylight power is bounded and the scenario transforms MW to MWh", () => {
  assert.equal(potential(farm, noon), 100);
  const x = solarScenario([farm], scan, fixed, noon, 50);
  assert.equal(x.peak, 50);
  assert.equal(x.points.length, 7);
  assert.ok(Math.abs(x.energy - 25) < 1e-6);
  assert.equal(x.up + x.down, 0);
  assert.equal(solarScenario([farm], scan, fixed, noon, 25).peak, 25);
  assert.equal(solarScenario([farm], scan, fixed, noon, 75).peak, 75);
});
test("nighttime differs from a stale, future or missing model", () => {
  const midnight = noon + 43200000;
  const x = solarScenario(
    [farm],
    { ...scan, at: midnight },
    fixed,
    midnight,
    50,
  );
  assert.equal(x.energy, 0);
  assert.ok(x.points.every((p) => p.count === 0));
  for (const stamp of [noon - 1, noon + 3 * step + 1])
    assert.equal(solarScenario([farm], scan, fixed, stamp, 50), null);
  assert.equal(solarScenario([], scan, fixed, noon, 50), null);
  assert.equal(
    solarScenario(
      [farm],
      { ...scan, cells: new Uint8Array(2) },
      fixed,
      noon,
      50,
    ),
    null,
  );
  assert.equal(solarScenario([farm], scan, null, noon, 50), null);
  assert.equal(solarScenario([farm], scan, fixed, noon, 105), null);
});
test("crossing a site increases replacement supply and departure releases it", () => {
  const site = { ...farm, index: 311 * width + 649 };
  const frame = (at, x) => {
    const cells = new Uint8Array(width * height);
    for (let y = 310; y < 314; y++)
      cells.fill(strong, y * width + x, y * width + x + 4);
    return { cells, at };
  };
  const current = frame(noon, 643);
  const path = motion(frame(noon - 2 * step, 640), current);
  const result = solarScenario([site], current, path, noon, 50);
  assert.deepEqual(
    result.points.map((p) => p.count),
    [0, 0, 1, 1, 1, 0, 0],
  );
  assert.equal(result.up, 50);
  assert.equal(result.down, 50);
  assert.ok(Math.abs(result.energy - 12.5) < 1e-6);
  const steady = motion(frame(noon - 2 * step, 643), current);
  assert.equal(steady.footprint[site.index - 5], 63);
});
const series = (minutes, values) =>
  values.map((x, i) => [noon + (i - 2) * minutes * 60000, { A: x }]);
test("price projection never sees future observations and distinguishes high from rising", () => {
  const rt = series(15, [50, 70, 90, 999]);
  const x = priceTrend(rt, "texas", noon);
  assert.equal(x.locations[0].crossing, noon + 3 * step);
  assert.equal(x.locations[0].end, 105);
  assert.deepEqual(x, priceTrend(rt.slice(0, -1), "texas", noon));
  assert.equal(
    priceTrend(series(5, [110, 120, 115]), "spp", noon).locations[0].crossing,
    undefined,
  );
  assert.equal(
    priceTrend(series(5, [-20, -10, 0]), "miso", noon).locations[0].rt,
    0,
  );
});
test("missing, delayed or failed market feeds cannot issue a spike watch", () => {
  const rt = series(5, [50, 70, 90]);
  assert.equal(priceTrend([rt[0], rt[2]], "miso", noon), null);
  assert.equal(priceTrend(rt, "spp", noon + 2 * step + 1), null);
  assert.equal(priceTrend(series(5, [50, null, 90]), "miso", noon), null);
  const feeds = {
    prices: { error: true, series: { rt } },
    reserves: {
      series: [
        [noon - 4 * step, 100],
        [noon + step, 200],
      ],
    },
  };
  const x = priceWatch(feeds, "spp", noon);
  assert.equal(x.prices, null);
  assert.equal(x.reserve, undefined);
});
test("only the published target hour matches, and a measured zero reserve is valid", () => {
  const feeds = {
    prices: {
      series: {
        rt: series(15, [50, 60, 70]),
        da: [
          [noon, { A: 44 }],
          [noon + 3600000, { A: 110 }],
        ],
      },
    },
    reserves: { series: [[noon, 0]] },
  };
  const x = priceWatch(feeds, "texas", noon);
  assert.equal(x.dayAhead.A, 110);
  assert.equal(x.reserve[1], 0);
  feeds.prices.series.da.pop();
  assert.equal(priceWatch(feeds, "texas", noon).dayAhead, undefined);
});
