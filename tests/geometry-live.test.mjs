import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { lineExample, polygonExample, example } from "../web/layers/bundled.ts";
import {
  registerLayer,
  parseLayer,
  featuresOf,
  shape,
  freshness,
} from "../web/layers/sdk.ts";
import { priceSpread, registerAdapter, refresh } from "../web/layers/live.ts";
import { initialCatalog, catalog } from "../web/layers/catalog.ts";
import { syncLayers, layerId } from "../web/layers/render.ts";

test("v1 remains valid while v2 accepts GeoJSON points, paths and closed rings with holes", () => {
  const point = featuresOf(parseLayer(example))[0];
  assert.equal(point.geometry.type, "Point");
  const v2 = parseLayer({ ...lineExample, features: [point] });
  assert.equal(shape(v2), "Point");
  assert.equal(shape(parseLayer(lineExample)), "LineString");
  const poly = structuredClone(polygonExample);
  poly.features[0].geometry.coordinates.push([
    [-100.4, 30.1],
    [-100.4, 30.2],
    [-100.3, 30.1],
    [-100.4, 30.1],
  ]);
  assert.equal(shape(parseLayer(poly)), "Polygon");
});

test("v2 rejects malformed or oversized geometry and invalid feature combinations", () => {
  const bad = [
    ["MultiPoint", [[0, 0]]],
    ["Point", [181, 10]],
    ["LineString", [[0, 0]]],
    [
      "LineString",
      [
        [0, 0],
        [0, 0],
      ],
    ],
    [
      "LineString",
      [
        [0, 0],
        [1, 2, 3],
      ],
    ],
    [
      "LineString",
      [
        [0, 0],
        [1, Infinity],
      ],
    ],
    [
      "LineString",
      [
        [179, 0],
        [-179, 0],
      ],
    ],
    ["Polygon", []],
    [
      "Polygon",
      [
        [
          [0, 0],
          [1, 1],
          [2, 2],
          [0, 0],
        ],
      ],
    ],
    [
      "Polygon",
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      ],
    ],
    [
      "Polygon",
      Array(65).fill([
        [0, 0],
        [0, 1],
        [1, 1],
        [0, 0],
      ]),
    ],
  ];
  for (const [type, coordinates] of bad) {
    const example = structuredClone(lineExample);
    example.features[0].geometry = { type, coordinates };
    assert.throws(() => parseLayer(example));
  }
  assert.throws(
    () =>
      parseLayer({
        ...lineExample,
        features: [...lineExample.features, ...polygonExample.features],
      }),
    /one geometry/,
  );
  const line = Array.from({ length: 18000 }, (_, i) => [i / 1000, 1]);
  const long = {
    ...lineExample,
    features: ["a", "b", "c"].map((id) => ({
      id,
      label: id,
      value: 1,
      geometry: { type: "LineString", coordinates: line },
    })),
  };
  assert.throws(() => parseLayer(long), /50,000/);
});

const end = Date.parse("2026-11-01T06:15:00Z");
function feed(t = end, rt = 23, da = 15) {
  return {
    prices: {
      series: {
        rt: [[t, { North: rt, South: 9 }]],
        da: [[Math.ceil(t / 3600000) * 3600000, { North: da, West: 5 }]],
      },
    },
  };
}
const enabled = (adapter) => ({
  ...registerAdapter([], adapter)[0],
  enabled: true,
});

test("spread uses the matching interval, preserves negative and zero values, omits gaps", () => {
  const data = feed(end, 0, 12.05);
  data.prices.series.da.push([
    Date.parse("2026-11-01T08:00:00Z"),
    { North: 99 },
  ]);
  const result = priceSpread.read(data);
  assert.equal(result.asOf, "2026-11-01T06:15:00Z");
  assert.deepEqual(
    result.features.map((p) => [p.id, p.value]),
    [["north", -12.05]],
  );
  assert.equal(priceSpread.read(feed(end, 2, 2)).features[0].value, 0);
  assert.equal(priceSpread.read(feed(end, 1, NaN)), null);
  assert.equal(priceSpread.read({}), null);
  assert.equal(
    priceSpread.read({ prices: { ...data.prices, error: true } }),
    null,
  );
});

test("feed failures, malformed results and older intervals retain last valid data until recovery", () => {
  const pending = enabled(priceSpread);
  assert.equal(refresh(pending, priceSpread, null).status, "unavailable");
  const first = refresh(pending, priceSpread, feed());
  assert.equal(first.status, "current");
  assert.equal(freshness(first.layer, end + 26 * 60000), "Stale snapshot");
  for (const [adapter, input] of [
    [priceSpread, null],
    [priceSpread, feed(end - 900000)],
    [
      {
        ...priceSpread,
        read() {
          throw Error("external text");
        },
      },
      {},
    ],
    [{ ...priceSpread, read: () => ({ asOf: "bad", features: [] }) }, {}],
    [{ ...priceSpread, geometry: "Polygon" }, feed()],
  ]) {
    const delayed = refresh(first, adapter, input);
    assert.equal(delayed.status, "delayed");
    assert.equal(delayed.layer, first.layer);
  }
  const next = refresh(first, priceSpread, feed(end + 900000, 20, 25));
  assert.equal(next.status, "current");
  assert.equal(next.layer.features[0].value, -5);
  assert.equal(
    refresh(next, priceSpread, feed(end + 900000, 28, 25)).layer.features[0]
      .value,
    3,
  );
  assert.throws(() => registerAdapter([pending], priceSpread));
});

test("a reviewed adapter may produce live lines and polygons", () => {
  for (const example of [lineExample, polygonExample]) {
    const { asOf, layerVersion, features, ...metadata } = example;
    const adapter = {
      metadata,
      geometry: shape(example),
      read: () => ({ asOf, features }),
    };
    assert.deepEqual(refresh(enabled(adapter), adapter, {}).layer, example);
  }
});

test("MapLibre allocates the right styles, updates sources in place and frees them on disable", () => {
  const active = new Map(),
    sources = new Map(),
    styles = new Map();
  let updates = 0;
  const map = {
    addSource(id, data) {
      assert.ok(!sources.has(id));
      sources.set(id, data.data);
    },
    addLayer(layer, before) {
      styles.set(layer.id, layer);
      if (layer.type === "fill") assert.equal(before, "lines");
    },
    getSource(id) {
      return {
        setData(data) {
          updates++;
          sources.set(id, data);
        },
      };
    },
    removeLayer(id) {
      styles.delete(id);
    },
    removeSource(id) {
      assert.ok(!styles.has(id));
      sources.delete(id);
    },
  };
  let state = initialCatalog();
  function apply(action) {
    state = catalog(state, action);
    assert.deepEqual(syncLayers(map, active, state.entries), []);
  }
  for (const id of [lineExample.id, polygonExample.id, priceSpread.metadata.id])
    apply({ type: "toggle", id });
  assert.deepEqual(
    [...styles.values()].map((l) => l.type),
    ["line", "fill"],
  );
  apply({ type: "refresh", feeds: feed() });
  const id = layerId(priceSpread.metadata.id);
  assert.equal(styles.get(id).type, "circle");
  apply({ type: "refresh", feeds: feed(end + 900000, 30, 21) });
  assert.equal(updates, 1);
  assert.equal(sources.get(id).features[0].properties.value, 9);
  apply({ type: "refresh", feeds: null });
  assert.equal(updates, 1);
  for (const id of [lineExample.id, polygonExample.id, priceSpread.metadata.id])
    apply({ type: "toggle", id });
  apply({ type: "refresh", feeds: feed() });
  assert.equal(active.size + sources.size + styles.size, 0);
});

test("the guide's route and polygon can both be imported locally", () => {
  const guide = readFileSync(new URL("../LAYERS.md", import.meta.url), "utf8");
  const [, route, geometry] = guide
    .split("```json")
    .slice(1)
    .map((s) => JSON.parse(s.split("```")[0]));
  assert.equal(shape(parseLayer(route)), "LineString");
  route.features[0].geometry = geometry;
  assert.equal(shape(parseLayer(route)), "Polygon");
});
