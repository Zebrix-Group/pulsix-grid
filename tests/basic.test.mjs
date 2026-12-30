import test from "node:test";
import assert from "node:assert/strict";
import {
  fitBasic,
  frame,
  project,
  zoomBasic,
  resizeBasic,
  segmentDistance,
  paths,
  startMap,
} from "../web/basic.ts";

test("startup failure clears partial DOM and signals basic mode", () => {
  let cleared = false;
  const result = [];
  const stop = startMap(
    {
      replaceChildren() {
        cleared = true;
      },
    },
    () => {
      throw Error("WebGL unavailable");
    },
    (why) => result.push(why),
  );
  assert.equal(stop, undefined);
  assert.ok(cleared);
  assert.deepEqual(result, ["startup"]);
});
test("context loss enters basic mode and disposal does not trigger a second failure", () => {
  const canvas = new EventTarget();
  const lost = () => canvas.dispatchEvent(new Event("webglcontextlost"));
  const result = [];
  const stop = startMap(
    {},
    () => ({ getCanvas: () => canvas, remove: lost }),
    (why) => result.push(why),
  );
  assert.deepEqual(result, []);
  lost();
  stop();
  lost();
  assert.deepEqual(result, ["lost"]);
});
test("zoom anchors the pointer, fits on a phone, and wraps the Aleutians", () => {
  assert.deepEqual(project([179, 52]), project([-181, 52]));
  const f = frame(360, 470, false);
  const bounds = [
    [-106, 25],
    [-93, 37],
  ];
  const c = fitBasic(bounds, f);
  for (const coord of bounds) {
    const [x, y] = project(coord);
    assert.ok(
      c.x + x * c.scale >= f.left - 1 &&
        c.x + x * c.scale <= f.left + f.width + 1,
    );
    assert.ok(
      c.y + y * c.scale >= f.top - 1 &&
        c.y + y * c.scale <= f.top + f.height + 1,
    );
  }
  const z = zoomBasic(c, [100, 90], 2, c.scale);
  assert.ok(Math.abs((100 - c.x) / c.scale - (100 - z.x) / z.scale) < 1e-10);
  assert.ok(Math.abs((90 - c.y) / c.scale - (90 - z.y) / z.scale) < 1e-10);
  assert.ok(zoomBasic(c, [0, 0], 0, c.scale).scale > 0);
});
test("national paths retain separate lines and regional hit tests stop at endpoints", () => {
  const coordinates = [
    [
      [0, 0],
      [1, 0],
    ],
    [
      [2, 3],
      [2, 4],
    ],
  ];
  assert.deepEqual(
    paths({ geometry: { type: "MultiLineString", coordinates } }),
    coordinates,
  );
  assert.equal(segmentDistance([2, 0], ...coordinates[0]), 1);
  assert.equal(segmentDistance([3, 3.5], ...coordinates[1]), 1);
  assert.equal(segmentDistance([3, 4], [0, 0], [0, 0]), 5);
});

test("a resize keeps the focused plant centered at the same relative zoom", () => {
  const plant = project([-97.8, 32.3]);
  const before = [720, 380],
    after = [180, 260];
  const cam = {
    x: before[0] - plant[0] * 120,
    y: before[1] - plant[1] * 120,
    scale: 120,
  };
  const next = resizeBasic(cam, before, after, 0.5);
  assert.equal(next.scale, 60);
  assert.ok(Math.abs(plant[0] * next.scale + next.x - after[0]) < 1e-10);
  assert.ok(Math.abs(plant[1] * next.scale + next.y - after[1]) < 1e-10);
});
