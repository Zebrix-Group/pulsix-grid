import test from "node:test";
import assert from "node:assert/strict";
import {
  checkAreas,
  publishedAreas,
  searchUtilities,
} from "../web/utilityData.ts";
import {
  evidence,
  offers,
  rateNotes,
  stateMaps,
} from "../web/utilityEvidence.ts";
const key = "12647-MN";
const data = {
  profiles: {
    [key]: {
      id: 12647,
      name: "ALLETE, Inc.",
      state: "MN",
      territoryFile: "mn",
      counties: [],
    },
    "1015-TX": { id: 1015, name: "Austin Energy", state: "TX", counties: [] },
  },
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
test("state boundaries are complete, isolated from county areas and selectable by profile", () => {
  const areas = { [key]: polygon };
  assert.equal(checkAreas(data, "mn", { state: "MN", areas }), areas);
  for (const bad of [
    { state: "MN", areas: {} },
    { state: "MN", areas: { "1015-TX": polygon } },
    { state: "MN", areas: { [key]: { type: "Point", coordinates: [0, 0] } } },
    { state: "TX", areas },
  ])
    assert.throws(() => checkAreas(data, "mn", bad));
  assert.deepEqual(searchUtilities(data, "Minnesota Power", "MN", "", ""), [
    key,
  ]);
  const fc = publishedAreas(["1015-TX", key], areas);
  assert.equal(fc.features.length, 1);
  assert.equal(fc.features[0].properties.id, key);
  assert.equal(fc.features[0].geometry, polygon);
  assert.equal(publishedAreas([], areas).features.length, 0);
});
test("MISO filing links and provider notes have traceable sources", () => {
  const stations = evidence.filter(
    (e) =>
      e.region === "miso" &&
      ["Wilmarth", "Quarry", "Wilton", "Big Stone South"].includes(e.name),
  );
  assert.ok(
    stations.length >= 4 &&
      stations.every(
        (e) => e.refs.length && e.utility && e.source.startsWith("https://"),
      ),
  );
  for (const [id, [name, terms, url]] of Object.entries(rateNotes))
    assert.ok(name && terms && url.startsWith("https://") && offers[id]);
  for (const [, url] of Object.values(stateMaps))
    assert.ok(url.startsWith("https://"));
});
