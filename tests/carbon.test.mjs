import assert from "node:assert/strict";
import test from "node:test";
import { carbonTimeline, carbonAt, share } from "../web/carbon.ts";
import { ids } from "../web/region.ts";
const h = 3600000;
function example() {
  const rows = [
    { end: h, intensity: 0 },
    { end: h * 2, intensity: 25 },
  ];
  return {
    areas: Object.fromEntries(
      [...ids, "national"].map((k) => [k, rows.slice()]),
    ),
  };
}
test("national comparison uses the latest common hour without changing each ISO's own timeline", () => {
  const r = example();
  r.areas.pjm.pop();
  assert.equal(carbonTimeline(r, "national").at(-1).end, h);
  assert.equal(carbonTimeline(r, "nyiso").at(-1).end, 2 * h);
  assert.equal(carbonAt(r, "pjm", 2 * h), undefined);
  assert.equal(carbonAt(r, "pjm", h).intensity, 0);
});
test("missing market leaves a gap and preserves the Lower 48", () => {
  const r = example();
  r.areas.miso = [];
  assert.equal(carbonTimeline(r, "national").length, 2);
  assert.equal(carbonAt(r, "miso", h), undefined);
  assert.equal(share({ generationMWh: 10000 }, 1), "<0.1%");
});
