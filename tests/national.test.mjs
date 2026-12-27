import test from "node:test";
import assert from "node:assert/strict";
import { comparison, selection } from "../web/comparison.ts";
import { ids, parseRegion } from "../web/region.ts";

test("individual ISO and national routes are allowlisted", () => {
  assert.equal(ids.length, 7);
  for (const key of [...ids, "national"]) assert.equal(parseRegion(key), key);
  for (const key of ["unknown", "../miso", "__proto__", "constructor", null])
    assert.equal(parseRegion(key), "texas");
  assert.deepEqual(selection(""), ids);
  assert.deepEqual(selection("?isos="), []);
  assert.deepEqual(selection("?isos=pjm,texas,pjm,bad"), ["texas", "pjm"]);
});

test("selected demand uses common UTC hours independently of national reports", () => {
  const areas = Object.fromEntries(ids.map((k) => [k, []]));
  areas.national = [
    [1, 500],
    [2, 520],
  ];
  areas.pjm = [
    [1, 100],
    [2, 90],
  ];
  areas.texas = [[1, 0]];
  const rows = comparison({ areas }, ["texas", "pjm"]);
  assert.equal(rows[0].sum, 100);
  assert.equal(rows[0].total, 500);
  assert.equal(rows[1].sum, null);
  assert.equal(rows[1].total, 520);
  assert.equal(comparison({ areas }, ["pjm"])[1].sum, 90);
  assert.equal(comparison({ areas }, [])[0].sum, null);
  assert.deepEqual(comparison(undefined, ids), []);
});
