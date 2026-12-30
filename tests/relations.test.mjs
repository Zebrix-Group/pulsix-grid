import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contains,
  distanceKm,
  links,
  fromDirectory,
} from "../web/relations.ts";

const id = "44372-TX";
const utility = { layer: "utility", ref: id };
const point = (ref, coordinates = [0, 0]) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates },
  properties: { ref, name: "Example" },
});
const catalog = {
  profiles: { [id]: ["Example", 2, 1] },
  reports: { 123: [id, 138] },
};
const line = {
  type: "Feature",
  geometry: {
    type: "LineString",
    coordinates: [
      [-1, 0],
      [1, 0],
      [1, 0],
    ],
  },
  properties: {
    ref: "way/172111112",
    name: "Tradinghouse - Venus 345kV",
    kv: 345,
  },
};
test("plant reports follow IDs in both directions, only in the active map", () => {
  const map = { plants: [point(123), point(321)] };
  const result = links(utility, map, catalog, []);
  assert.deepEqual(
    result.reported.map((e) => e.ref),
    ["123"],
  );
  const back = links(result.reported[0], map, catalog, []).reported;
  assert.equal(back[0].ref, id);
  assert.match(back[0].detail, /138 kV/);
  assert.equal(links(result.reported[0], {}, catalog, []).reported.length, 0);
  assert.equal(
    links({ layer: "plants", ref: "321" }, map, catalog, []).reported.length,
    0,
  );
});
test("ambiguous directory reports never choose a winner", () => {
  const profile = {
    name: "Same",
    programs: [],
    connections: [[123, "Example", "TX", "Example", 138]],
  };
  const grid = fromDirectory({
    profiles: { [id]: profile, "1-TX": profile, "2-TX": profile },
  });
  assert.deepEqual(grid.reports, {});
});
test("a filing requires a matching line reference, label and voltage", () => {
  const rows = links(utility, { lines: [line] }, catalog, []).reported;
  assert.equal(rows.length, 1);
  assert.equal(
    links(rows[0], { lines: [line] }, catalog, []).reported[0].ref,
    id,
  );
  for (const mismatch of [
    { kv: 115 },
    { name: "Other" },
    { ref: "way/other" },
  ]) {
    const lines = [
      { ...line, properties: { ...line.properties, ...mismatch } },
    ];
    assert.deepEqual(links(utility, { lines }, catalog, []).reported, []);
    assert.deepEqual(links(rows[0], { lines }, catalog, []).reported, []);
  }
});
test("distance uses the closest span, clamps at endpoints and respects the date line", () => {
  assert.ok(Math.abs(distanceKm([0, 0.01], line) - 1.112) < 0.01);
  assert.ok(distanceKm([1.5, 0], line) > 55);
  assert.ok(distanceKm([179.99, 0], point(1, [-179.99, 0])) < 3);
  assert.ok(distanceKm([180, 0], line) > 19000);
});
test("nearby buildings disappear on withdrawal and imply no service path", () => {
  const twins = [{ key: "demo", name: "Demo", origin: [0, 0.01] }];
  const layers = {
    lines: [line],
    stations: [point("a"), point("b"), point("c"), point("d", [0, 1])],
  };
  const result = links({ layer: "twins", ref: "demo" }, layers, catalog, twins);
  assert.deepEqual(result.reported, []);
  assert.deepEqual(result.nearby.map((e) => e.layer).sort(), [
    "lines",
    "stations",
    "stations",
  ]);
  const segment = result.nearby.find((e) => e.layer === "lines");
  assert.equal(
    links(segment, layers, catalog, twins).nearby.filter(
      (e) => e.layer === "twins",
    ).length,
    1,
  );
  assert.ok(
    !links(segment, layers, catalog, []).nearby.some(
      (e) => e.layer === "twins",
    ),
  );
});
test("territory overlaps are independent and polygon holes are excluded", () => {
  const ring = (r) => [
    [-r, -r],
    [-r, r],
    [r, r],
    [r, -r],
    [-r, -r],
  ];
  const shape = { type: "Polygon", coordinates: [ring(4), ring(1)] };
  assert.equal(contains(shape, [0, 0]), false);
  assert.equal(contains(shape, [2, 0]), true);
  assert.equal(
    contains(
      { type: "MultiPolygon", coordinates: [shape.coordinates, [ring(3)]] },
      [2, 0],
    ),
    true,
  );
  assert.equal(contains(shape, [5, 0]), false);
});

import { graphArcs } from "../web/graphArcs.ts";
test("3D arcs anchor to the closest span, and never survive a withdrawn twin", () => {
  const site = { key: "demo", origin: [0, 0.01], name: "Site" };
  const node = { layer: "twins", ref: site.key };
  const target = { layer: "lines", ref: line.properties.ref };
  const args = [{}, undefined, [], [target], []];
  const arcs = graphArcs(node, { lines: [line] }, [site], ...args);
  assert.equal(arcs[0].kind, "nearby");
  assert.deepEqual(arcs[0].end, [0, 0]);
  assert.deepEqual(graphArcs(node, { lines: [line] }, [], ...args), []);
  const back = graphArcs(
    target,
    { lines: [line] },
    [site],
    {},
    undefined,
    [],
    [node],
    [],
  );
  assert.deepEqual(back[0].start, [0, 0]);
});
test("report arcs use an area anchor and omit utilities with no location", () => {
  const directory = { profiles: { [id]: { counties: [] } } };
  const args = [
    utility,
    { plants: [point("123")] },
    [],
    directory,
    undefined,
    [{ layer: "plants", ref: "123" }],
    [],
    [],
  ];
  assert.deepEqual(graphArcs(...args), []);
  const shape = {
    type: "Polygon",
    coordinates: [
      [
        [1, 1],
        [3, 1],
        [3, 3],
        [1, 3],
        [1, 1],
      ],
    ],
  };
  args[4] = shape;
  const [arc] = graphArcs(...args);
  assert.deepEqual(arc.start, [2, 2]);
  assert.equal(arc.kind, "report");
});
