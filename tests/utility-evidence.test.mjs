import test from "node:test";
import assert from "node:assert/strict";
import {
  austinEstimate,
  delivery,
  evidence,
  filedOwner,
  offers,
} from "../web/utilityEvidence.ts";

test("Austin inside-city charges step through four tiers plus riders", () => {
  assert.deepEqual(
    [0, 300, 900, 1000, 2000, 2500].map(austinEstimate),
    [17.35, 52.39, 125.61, 140.32, 287.41, 378.59],
  );
  for (const kwh of [-1, Infinity, NaN])
    assert.throws(() => austinEstimate(kwh));
});

test("Texas delivery examples include both recurring charges", () => {
  for (const [key, d] of Object.entries(delivery)) {
    assert.ok(
      offers[key]?.every(
        ([, terms, url]) => terms && url.startsWith("https://"),
      ),
    );
    if (d.report === "AEP") continue; // Published rates rounded to tenths of a cent
    [500, 1000, 2000].forEach((usage, i) => {
      assert.equal(
        Math.round((d.customer + d.meter) * 100 + usage * Number(d.energy)) /
          100,
        d.bills[i],
      );
    });
  }
});

test("filing annotations require an exact mapped asset, not a nearby line or station", () => {
  const seen = new Set();
  for (const e of evidence) {
    const layer = e.kind === "Line" ? "lines" : "stations";
    assert.ok(e.source.startsWith("https://"));
    for (const ref of e.refs) {
      assert.ok(!seen.has(ref));
      seen.add(ref);
      assert.equal(filedOwner(layer, ref, e.mapping, e.voltage), e);
      assert.equal(filedOwner(layer, "way/0", e.mapping, e.voltage), undefined);
      assert.equal(filedOwner(layer, ref, "Renamed", e.voltage), undefined);
      assert.equal(filedOwner("plants", ref, e.mapping, e.voltage), undefined);
      if (e.voltage)
        assert.equal(filedOwner(layer, ref, e.mapping, 69), undefined);
    }
  }
  assert.ok(seen.size >= 10);
});
