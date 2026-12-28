import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { example, bundledLayers } from "../web/layers/bundled.ts";
import { adapters } from "../web/layers/live.ts";
import { initialCatalog, catalog } from "../web/layers/catalog.ts";
import { layerId, syncLayers } from "../web/layers/render.ts";
import {
  parseLayer,
  registerLayer,
  freshness,
  maxLayers,
} from "../web/layers/sdk.ts";

test("all bundled layers validate with distinct IDs and start disabled", () => {
  const state = initialCatalog();
  assert.equal(state.error, "");
  assert.equal(state.entries.length, bundledLayers.length + adapters.length);
  assert.ok(state.entries.every((e) => !e.enabled && !e.local));
  assert.ok(state.entries.some((e) => e.layer.id === example.id));
});

test("reject invalid geometry, values, metadata, versions and executable fields", () => {
  for (const change of [
    (l) => (l.layerVersion = 2),
    (l) => (l.id = "../plants"),
    (l) => (l.title = "  "),
    (l) => (l.license = ""),
    (l) => (l.source = null),
    (l) => (l.unit = "  "),
    (l) => (l.observation = "live"),
    (l) => (l.color = "red"),
    (l) => (l.asOf = "2026-02-29T12:00:00Z"),
    (l) => (l.asOf = "2026-02-28"),
    (l) => (l.freshForMinutes = -1),
    (l) => (l.points = []),
    (l) => (l.points = Array(5001).fill(l.points[0])),
    (l) => (l.points[0].value = NaN),
    (l) => (l.points[0].value = Infinity),
    (l) => (l.points[0].label = " "),
    (l) => (l.points[0].coordinates = [200, 34]),
    (l) => (l.points[0].coordinates = [34, -95]),
    (l) => (l.points[0].coordinates = [1, 2, 3]),
    (l) => (l.points[0].id = l.points[1].id),
    (l) => (l.points[0].url = "private-canary"),
    (l) => (l.script = "private-canary"),
  ]) {
    const invalid = structuredClone(example);
    change(invalid);
    assert.throws(
      () => parseLayer(invalid),
      (e) => !e.message.includes("private-canary"),
      String(change),
    );
  }
});

test("duplicate IDs and limits leave the original catalog unchanged", () => {
  const state = initialCatalog();
  const result = catalog(state, { type: "add", input: example });
  assert.match(result.error, /already registered/);
  assert.equal(result.entries, state.entries);
  assert.deepEqual(catalog(state, { type: "remove", id: example.id }), state);
  let entries = [];
  for (let i = 0; i < maxLayers; i++)
    entries = registerLayer(entries, { ...example, id: "layer-" + i });
  assert.throws(() => registerLayer(entries, example), /Remove/);
});

test("freshness uses the snapshot clock, including future dates", () => {
  const t = Date.parse(example.asOf);
  assert.equal(freshness(example, t - 1), "Future timestamp");
  assert.equal(freshness(example, t + 3600000), "Within freshness window");
  assert.equal(freshness(example, t + 3600001), "Stale snapshot");
});

function fakeMap() {
  const sources = new Map(),
    layers = new Map();
  return {
    sources,
    layers,
    addSource(id, source) {
      assert.ok(!sources.has(id));
      sources.set(id, source);
    },
    addLayer(layer) {
      assert.ok(sources.has(layer.source));
      assert.ok(!layers.has(layer.id));
      layers.set(layer.id, layer);
    },
    removeLayer(id) {
      assert.ok(layers.delete(id));
    },
    removeSource(id) {
      assert.ok(!layers.has(id));
      assert.ok(sources.delete(id));
    },
  };
}

test("toggling and removing isolates map resources, even with a built-in name", () => {
  const map = fakeMap(),
    active = new Map();
  let state = initialCatalog();
  function update(action) {
    state = catalog(state, action);
    assert.equal(state.error, "");
    syncLayers(map, active, state.entries);
    syncLayers(map, active, state.entries);
  }
  update({ type: "add", input: { ...example, id: "plants" } });
  assert.ok(!map.sources.has("plants"));
  const local = map.sources.get(layerId("plants"));
  assert.equal(local.data.features.length, example.points.length);
  assert.deepEqual(local.data.features[0].geometry, {
    type: "Point",
    coordinates: example.points[0].coordinates,
  });
  assert.deepEqual(local.data.features[0].properties, {
    ref: example.points[0].id,
    value: example.points[0].value,
  });
  for (let i = 0; i < 4; i++) {
    update({ type: "toggle", id: example.id });
    assert.equal(map.layers.size, 2);
    assert.equal(
      map.layers.get(layerId(example.id)).paint["circle-color"],
      example.color,
    );
    update({ type: "toggle", id: example.id });
    assert.equal(map.layers.size, 1);
    assert.equal(map.sources.get(layerId("plants")), local);
  }
  update({ type: "remove", id: "plants" });
  assert.equal(map.sources.size + map.layers.size + active.size, 0);
});

test("interconnection queue dots grow with MW and other layers keep a fixed size", () => {
  const map = fakeMap();
  let state = initialCatalog();
  for (const id of ["interconnection-queues", "other"])
    state = catalog(state, { type: "add", input: { ...example, id } });
  syncLayers(map, new Map(), state.entries);
  const radius = (id) => map.layers.get(layerId(id)).paint["circle-radius"];
  assert.equal(radius("interconnection-queues")[0], "interpolate");
  assert.equal(radius("other"), 7);
});

test("a failed layer rolls back its source and leaves other layers usable", () => {
  const map = fakeMap(),
    active = new Map();
  const add = map.addLayer;
  map.addLayer = (layer) => {
    if (layer.id === layerId("bad")) throw Error("Rejected style");
    add(layer);
  };
  const entries = registerLayer(
    registerLayer([], { ...example, id: "bad" }),
    example,
  );
  const ids = syncLayers(map, active, entries);
  assert.deepEqual(ids, ["bad"]);
  assert.equal(map.sources.has(layerId("bad")), false);
  assert.equal(active.size, 1);
  const recovered = catalog({ entries, error: "" }, { type: "failed", ids });
  assert.deepEqual(
    recovered.entries.map((e) => e.enabled),
    [false, true],
  );
  assert.deepEqual(syncLayers(map, active, recovered.entries), []);
});

test("the documented JSON layer imports alongside the bundled catalog", () => {
  const guide = readFileSync(new URL("../LAYERS.md", import.meta.url), "utf8");
  const sample = JSON.parse(guide.split("```json")[1].split("```")[0]);
  const state = catalog(initialCatalog(), { type: "add", input: sample });
  assert.equal(state.error, "");
  assert.equal(state.entries.at(-1).enabled, true);
  assert.equal(state.entries.at(-1).layer.points[0].value, 8.5);
});
