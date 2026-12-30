import test from "node:test";
import assert from "node:assert/strict";
import {
  gridHref,
  ids,
  opensGlobe,
  parseRegion,
  requestedRegion,
  states,
} from "../web/region.ts";

const base = "/grid/map/";
test("homepage preview stays embedded from the map through forecasts and back", () => {
  let search = "?embed=1&region=national&isos=texas&radar=1";
  for (const view of [
    { models: "1", region: "national" },
    { region: "national" },
    { region: "texas", ai: "1" },
    { models: "1", region: "texas", series: "solar" },
    { region: "texas" },
    { demo: "1" },
    {},
  ]) {
    const next = gridHref(view, search, base);
    const url = new URL(next, "https://example.org");
    assert.equal(url.pathname, base);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      ...view,
      embed: "1",
    });
    search = url.search;
  }
});

test("standalone links never opt into framing and filters cannot inject parameters", () => {
  for (const search of ["", "?embed=0", "?embed=true", "?region=national"]) {
    assert.equal(
      gridHref({ region: "national", embed: "1" }, search, base),
      base + "?region=national",
    );
    assert.equal(
      gridHref({ series: "solar&embed=1" }, search, "/"),
      "/?series=solar%26embed%3D1",
    );
    assert.equal(gridHref({}, search, base), base);
  }
});

test("the national page opens on the globe unless it is flat or embedded", () => {
  assert.equal(opensGlobe("?region=national"), true);
  assert.equal(opensGlobe("?region=national&radar=1"), true);
  assert.equal(opensGlobe("?region=national&view=flat"), false);
  assert.equal(opensGlobe("?region=national&embed=1"), false);
  assert.equal(opensGlobe("?region=national&embed=1&view=3d"), true);
});

test("pulsixgrid.ai opens the country and every other link keeps its map", () => {
  const grid = (path, search) => requestedRegion("pulsixgrid.ai", path, search);
  for (const search of ["", "?view=3d", "?utm_source=x", "?region=national"])
    assert.equal(grid("/", search), "national");
  assert.equal(opensGlobe(""), true);
  assert.equal(grid("/", "?region=texas"), "texas");
  assert.equal(grid("/", "?region=miso"), "miso");
  assert.equal(grid("/", "?region=unknown"), "texas");
  for (const search of ["?demo=1", "?ai=1", "?utility=1015-TX"])
    assert.equal(grid("/", search), "texas");
  assert.equal(grid("/grid/map/", ""), "texas");
  assert.equal(requestedRegion("pulsixenergy.ai", "/grid/map/", ""), "texas");
  assert.equal(requestedRegion("127.0.0.1", "/", ""), "texas");
});

test("states without reports open their own map but never join the markets", () => {
  assert.equal(parseRegion("alaska"), "alaska");
  assert.equal(parseRegion("hawaii"), "hawaii");
  assert.equal(parseRegion("toString"), "texas");
  assert.deepEqual(
    ids.filter((id) => id in states),
    [],
  );
});
