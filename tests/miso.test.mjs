import test from "node:test";
import assert from "node:assert/strict";

// This file runs in an isolated node:test worker just like a new market page.
globalThis.location = new URL("http://localhost/?region=miso");
const { market, weatherPath, profile } = await import("../web/region.ts");
const { zones, ct, priceAt } = await import("../web/model.ts");
const { priceSpread } = await import("../web/layers/live.ts");
const { initialCatalog } = await import("../web/layers/catalog.ts");

test("MISO routes, all eight hubs and the local day use the market profile", () => {
  assert.equal(market, "MISO");
  assert.equal(weatherPath, "api/weather/miso/");
  assert.equal(zones.length, 8);
  assert.deepEqual(zones, Object.keys(profile.anchors));
  assert.equal(Object.keys(profile.states).length, 15);
  assert.equal(ct(Date.parse("2026-07-01T17:00:00Z")), "12:00 EST");
  assert.equal(ct(Date.parse("2026-01-01T17:00:00Z")), "12:00 EST");
  assert.ok(
    !initialCatalog().entries.some((e) => e.layer.id.startsWith("ercot")),
  );
});

test("MISO hub spreads pair five-minute and hour-ending prices with no substitution", () => {
  const end = Date.parse("2026-07-01T17:05:00Z");
  const series = {
    rt: [[end, { Minnesota: -3, Illinois: 0 }]],
    da: [[end + 55 * 60000, { Minnesota: 2 }]],
  };
  assert.deepEqual(priceAt(series, end, "Illinois"), [0, null]);
  const layer = priceSpread.read({ prices: { series } });
  assert.equal(priceSpread.metadata.id, "miso-price-spread");
  assert.equal(layer.features.length, 1);
  assert.equal(layer.features[0].value, -5);
  assert.deepEqual(
    layer.features[0].geometry.coordinates,
    profile.anchors.Minnesota,
  );
});
