import { test } from "node:test";
import assert from "node:assert/strict";
import { observations, stormLayer, weatherEntries } from "../web/weather.ts";
import { syncLayers } from "../web/layers/render.ts";

const t = Date.parse("2026-06-05T16:00:00Z"),
  m = 60000;
function fixture(rows) {
  return {
    checked: t,
    expected: 2,
    error: false,
    stations: [{ id: "test", coordinates: [-98, 31], name: "Test site", rows }],
  };
}
test("replay selects last eligible observation and never leaks future values", () => {
  const data = fixture([
    [t - 30 * m, 72, 5],
    [t - 3 * m, null, 0],
    [t + 2 * m, 98, 50],
  ]);
  assert.equal(
    observations("temperature", data, t + 5 * m, t).features[0].value,
    72,
  );
  assert.equal(observations("wind", data, t + 5 * m, t).features[0].value, 0);
  assert.equal(
    observations("temperature", data, t + 5 * m, null).features[0].value,
    98,
  );
  assert.equal(
    observations("temperature", data, t, t - 31 * m).features.length,
    0,
  );
});
test("delay, failure and coverage limits do not erase zero or invent readings", () => {
  const data = fixture([[t, 0, 0]]);
  assert.equal(
    observations("solar", data, t + 200 * m, null).features[0].delayed,
    true,
  );
  assert.equal(
    observations("solar", data, t + 5 * m, null).features[0].value,
    0,
  );
  assert.equal(
    observations("solar", data, t + 16 * m, t + 16 * m).features.length,
    0,
  );
  assert.equal(
    observations("wind", { ...data, error: true }, t, null).features[0].delayed,
    true,
  );
  assert.equal(
    observations("wind", data, t + 181 * m, null).features.length,
    0,
  );
  assert.deepEqual(
    weatherEntries(observations("solar", data, t + 361 * m, null), null),
    [],
  );
});
const event = {
  id: "sample",
  sent: t - m,
  expires: t + m,
  event: "Thunderstorm",
  area: "Synthetic area",
  severity: "Severe",
  polygons: [
    [
      [
        [-99, 30],
        [-98, 30],
        [-98, 31],
        [-99, 30],
      ],
    ],
  ],
};
const data = { checked: t, updated: t, error: false, alerts: [event] };
test("expired alerts disappear while missing, stale and empty feeds stay distinct", () => {
  assert.equal(stormLayer(data, t).layer.features.length, 1);
  assert.equal(stormLayer(data, t + m).events.length, 0);
  assert.equal(stormLayer({ ...data, error: true }, t), null);
  assert.equal(stormLayer(data, t + 6 * m), null);
  assert.equal(stormLayer({ ...data, alerts: [] }, t).events.length, 0);
  const invalid = stormLayer(
    {
      ...data,
      alerts: [
        { ...event, polygons: [] },
        { ...event, id: "other", polygons: [[[[0, 0]]]] },
      ],
    },
    t,
  );
  assert.equal(invalid.layer.features.length, 0);
  assert.equal(invalid.unmapped.length, 2);
});
test("station and storm layers coexist, style and clear independently", () => {
  const points = observations("temperature", fixture([[t, 72, 2]]), t, null);
  const storm = stormLayer(data, t).layer;
  const active = new Map(),
    styles = new Map();
  const map = {
    addLayer(s) {
      styles.set(s.id, s);
    },
    removeLayer(id) {
      styles.delete(id);
    },
    addSource() {},
    removeSource() {},
  };
  syncLayers(map, active, weatherEntries(points, storm));
  assert.equal(
    styles.get("community-weather:temperature").paint["circle-color"][0],
    "interpolate",
  );
  assert.equal(styles.get("community-weather:storms").type, "fill");
  syncLayers(map, active, weatherEntries(points, null));
  assert.equal(styles.size, 1);
  syncLayers(map, active, []);
  assert.equal(active.size, 0);
});
