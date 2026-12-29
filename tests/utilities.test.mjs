import test from "node:test";
import assert from "node:assert/strict";
import { searchUtilities, reportingAreas } from "../web/utilityData.ts";
const geometry = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [0, 1],
      [1, 0],
      [0, 0],
    ],
  ],
};
const data = {
  counties: {
    a: { name: "Dallas County", geometry },
    b: { name: "Concord County", geometry },
  },
  profiles: {
    x: {
      name: "City of Concord",
      id: 7,
      counties: ["b"],
      state: "NC",
      markets: [],
    },
    y: {
      name: "Oncor Electric",
      id: 44372,
      state: "TX",
      markets: ["ERCOT"],
      counties: ["a"],
    },
    z: {
      name: "Cooperative",
      id: 55,
      state: "TX",
      markets: ["SPP", "ERCOT"],
      counties: ["a"],
      territory: geometry,
    },
  },
};
test("utility searches prioritize company names and preserve market overlaps", () => {
  assert.equal(searchUtilities(data, "oncor", "", "", "")[0], "y");
  assert.deepEqual(searchUtilities(data, "44372", "", "", ""), ["y"]);
  assert.deepEqual(searchUtilities(data, "", "TX", "SPP", ""), ["z"]);
  assert.equal(searchUtilities(data, "Dallas", "TX", "ERCOT", "").length, 2);
  assert.equal(searchUtilities(data, "", "", "", "a").length, 2);
});
test("a reporting county is counted once. Reviewed boundaries replace the coarse footprint", () => {
  const rows = reportingAreas(data, ["x", "y", "z"], "").features;
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.properties.id === "a").properties.count, 2);
  assert.equal(
    reportingAreas(data, [], "z").features[0].properties.territory,
    true,
  );
  assert.equal(reportingAreas(data, [], "y").features[0].properties.id, "a");
});
test("the open map's utilities come first without hiding the rest", () => {
  const row = (name, state, markets = []) => ({
    ...data.profiles.x,
    name,
    state,
    markets,
  });
  const all = {
    ...data,
    profiles: {
      far: row("A Coop", "MS"),
      member: row("Z Power", "TX", ["ERCOT"]),
      nearby: row("B Power", "TX"),
      flagged: row("C Power", "MS", ["ERCOT"]),
    },
  };
  const list = (here, q = "") => searchUtilities(all, q, "", "", "", here);
  assert.deepEqual(list({ states: ["TX"], market: "ERCOT" }), [
    "member",
    "nearby",
    "far",
    "flagged",
  ]);
  // A closer name match still wins, and a map with no local match keeps every result.
  assert.equal(list({ states: ["TX"] }, "a coop")[0], "far");
  assert.equal(list({ states: ["AK"] }).length, 4);
  assert.deepEqual(list(undefined), ["far", "nearby", "flagged", "member"]);
});
