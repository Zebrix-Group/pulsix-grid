import test from "node:test";
import assert from "node:assert/strict";

globalThis.location = new URL("http://localhost/?region=spp");
const { market, weatherPath, profile, stateCount } =
  await import("../web/region.ts");
const { zones, ct, priceAt } = await import("../web/model.ts");
const { priceSpread } = await import("../web/layers/live.ts");

test("SPP uses its own weather routes and Central daylight time", () => {
  assert.equal(market, "SPP");
  assert.equal(stateCount, 17);
  assert.equal(weatherPath, "api/weather/spp/");
  assert.deepEqual(zones, ["North", "South", "West"]);
  assert.equal(ct(Date.parse("2026-11-01T06:00:00Z")), "01:00 CDT");
  assert.equal(ct(Date.parse("2026-11-01T07:00:00Z")), "01:00 CST");
});

test("SPP only maps spreads for hubs with a matching day-ahead hour", () => {
  const t = Date.parse("2026-07-01T17:05:00Z");
  const series = {
    rt: [[t, { North: 0, South: 2, West: -3 }]],
    da: [[t + 55 * 60000, { North: 5, West: -4 }]],
  };
  assert.deepEqual(priceAt(series, t, "South"), [2, null]);
  const layer = priceSpread.read({ prices: { series } });
  assert.equal(priceSpread.metadata.id, "spp-price-spread");
  assert.deepEqual(
    layer.features.map((f) => f.value),
    [-5, 1],
  );
  assert.deepEqual(
    layer.features[1].geometry.coordinates,
    profile.anchors.West,
  );
});
