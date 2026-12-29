import test from "node:test";
import assert from "node:assert/strict";
import {
  areaNote,
  inSource,
  sourcesFor,
  territorySource,
} from "../web/utilityData.ts";

test("state credits include all publishers and preserve the profile source", () => {
  const tx = sourcesFor("tx");
  assert.equal(tx.length, 3);
  const btu = { state: "TX", publisher: "tx2" };
  assert.match(territorySource(btu).name, /Bryan/);
  assert.match(territorySource({ state: "TX" }).name, /Austin/);
  assert.match(
    territorySource({ ...btu, archiveName: "Legacy" }).label,
    /Historical/,
  );
  assert.match(sourcesFor("nc")[0].name, /Blue Ridge/);
  assert.equal(sourcesFor("wi").length, 1);
  assert.equal(
    territorySource({ publisher: "wi2", state: "WI" }),
    sourcesFor("wi")[0],
  );
  assert.equal(
    new Set(sourcesFor("us").map((p) => p.url)).size,
    sourcesFor("us").length,
  );
});
test("certificate filter excludes both planning and historical maps", () => {
  for (const publisher of ["ak1", "ks1", "ms1"])
    assert.ok(inSource({ publisher }, "certificate"));
  for (const p of [
    { publisher: "ca" },
    { publisher: "ma1" },
    { state: "TX" },
    { archiveName: "old" },
  ])
    assert.ok(!inSource(p, "certificate"));
  assert.match(areaNote({ certificates: [5, 7] }), /5, 7/);
  assert.match(areaNote({ publisher: "ma1" }), /Town-level/);
  assert.ok(inSource({ archiveName: "A" }, "archive"));
  assert.ok(!inSource({ archiveName: "A" }, "local"));
});
