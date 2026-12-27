import assert from "node:assert/strict";
import test from "node:test";
import { selection, quote, delayed } from "../web/direct.ts";
const sample = {
  market: "nyiso",
  rt: { end: 300000, values: { NYC: 0, West: -1 } },
  da: { end: 3600000, values: { NYC: 20 } },
  reserves: {
    values: [
      { area: "NYC", price: 1 },
      { area: "West", price: 2 },
    ],
  },
};
test("NY reserve products follow the price zone, even if DA is missing", () => {
  const a = selection(sample, "", "West");
  assert.equal(a.place, "NYC");
  assert.equal(a.real, 0);
  assert.equal(a.ahead, 20);
  assert.equal(a.rows[0].price, 1);
  const b = selection(sample, "West", "NYC");
  assert.equal(b.rows[0].price, 2);
  assert.equal(b.ahead, undefined);
});
test("different delivery hours do not pair", () => {
  assert.equal(
    selection({ ...sample, da: { ...sample.da, end: 7200000 } }, "NYC", "")
      .ahead,
    undefined,
  );
});
test("independent reserve areas do not sum overlapping reports", () => {
  const r = selection(
    {
      ...sample,
      market: "isone",
      reserves: {
        values: [
          { area: "Rest of system", mw: 1 },
          { area: "Connecticut", mw: 2 },
        ],
      },
    },
    "NYC",
    "Connecticut",
  );
  assert.deepEqual(r.rows, [{ area: "Connecticut", mw: 2 }]);
});
test("preserve signed values, zero, stale reports and gaps", () => {
  assert.equal(quote(-3.5), "-3.50");
  assert.equal(quote(0), "0.00");
  assert.equal(quote(null), "—");
  assert.ok(delayed(sample.rt, 1300000, 15));
  assert.ok(!delayed(sample.rt, 1300000, 30));
  assert.ok(delayed({ ...sample.rt, error: true }, 300000, 15));
});
