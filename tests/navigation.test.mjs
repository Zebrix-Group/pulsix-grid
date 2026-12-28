import test from "node:test";
import assert from "node:assert/strict";
import { gridHref } from "../web/region.ts";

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
