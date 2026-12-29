import test from "node:test";
import assert from "node:assert/strict";
import {
  areaMode,
  areaSources,
  checkAreas,
  hasArea,
} from "../web/utilityData.ts";
import { ownershipMatch, evidence } from "../web/utilityEvidence.ts";

test("national preview checks inline and state coverage together", () => {
  assert.equal(Object.keys(areaSources).length, 51);
  for (const state of ["ak", "hi", "dc", "tx", "wy"])
    assert.equal(areaMode(state), state);
  const profiles = {
    "1-TX": { state: "TX", territory: {} },
    "2-KY": { state: "KY", territoryFile: "ky" },
    "3-IN": { state: "IN" },
  };
  const polygon = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  };
  const doc = { state: "US", areas: { "1-TX": polygon, "2-KY": polygon } };
  assert.equal(checkAreas({ profiles }, "us", doc), doc.areas);
  assert.ok(
    checkAreas({ profiles }, "tx", { state: "TX", areas: { "1-TX": polygon } }),
  );
  assert.throws(() =>
    checkAreas({ profiles }, "tx", { state: "TX", areas: { "2-KY": polygon } }),
  );
  assert.throws(() =>
    checkAreas({ profiles }, "us", { ...doc, areas: { "2-KY": polygon } }),
  );
  assert.ok(hasArea(profiles["1-TX"], "tx"));
  assert.ok(!hasArea(profiles["2-KY"], "tx"));
  assert.ok(!hasArea(profiles["3-IN"], "us"));
  for (const key of Object.keys(areaSources)) assert.equal(areaMode(key), key);
  for (const key of ["constructor", "../private", "XX", null])
    assert.equal(areaMode(key), "");
});
test("ownership search preserves the distinction between historical filings, tags and operation", () => {
  const item = evidence.find((e) => e.name === "West Rutland");
  const row = {
    ref: item.refs[0],
    name: item.mapping,
    kv: item.voltage,
    owner: "Third party",
    operator: "Grid Co",
  };
  assert.match(ownershipMatch("stations", row, "vermont"), /^Filing/);
  assert.equal(ownershipMatch("stations", { ...row, kv: 69 }, "vermont"), "");
  assert.match(ownershipMatch("stations", row, "third"), /^OSM owner/);
  assert.match(ownershipMatch("stations", row, "grid"), /^Operator/);
  assert.equal(ownershipMatch("plants", row, "grid"), "");
  for (const e of evidence)
    assert.ok(e.source.startsWith("https://") && e.owner && e.reference);
});
