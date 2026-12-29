import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Structures, tilesIn } from "../web/scene/pack.ts";
import { attach, spec, support, towers } from "../web/scene/structures.ts";
import { bays, blocks, tower, turbine } from "../web/scene/models.ts";

const close = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

// The layout scenery.py writes.
function pack(header, payload = Buffer.alloc(0)) {
  const head = Buffer.from(JSON.stringify(header));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  return new Uint8Array(Buffer.concat([size, head, payload]));
}
function structures(columns) {
  const kinds = { i4: Int32Array, u2: Uint16Array, u1: Uint8Array };
  const layout = {},
    chunks = [];
  let at = 0;
  for (const [key, list] of Object.entries(columns))
    layout[key] = list.map(([type, values]) => {
      const body = Buffer.from(kinds[type].from(values).buffer);
      const place = [type, at, values.length];
      const full = Buffer.concat([body, Buffer.alloc(-body.length & 3)]);
      chunks.push(full);
      at += full.length;
      return place;
    });
  return pack({ region: "texas", columns: layout }, Buffer.concat(chunks));
}
const e7 = (v) => v.map((x) => Math.round(x * 1e7));
const empty = [
  ["i4", []],
  ["i4", []],
  ["u2", []],
  ["u2", []],
  ["u1", []],
];
const sample = () =>
  new Structures(
    structures({
      codes: [["u1", [0, 3, 5]]],
      turbines: [
        ["i4", e7([-100, -100.01, -101])],
        ["i4", e7([32, 32, 32])],
        ["u2", [890, 0, 0]],
        ["u2", [1270, 0, 0]],
      ],
      panels: [
        ["i4", e7([-100])],
        ["i4", e7([32])],
        ["u2", [900]],
        ["u2", [24]],
        ["u1", [128]],
      ],
      yards: empty,
      transformers: empty.slice(0, 2),
      units: [
        ["i4", e7([-100])],
        ["i4", e7([32])],
        ["u1", [2]],
      ],
      rounds: [...empty.slice(0, 3), empty[4]],
      buildings: [
        ["i4", e7([-100, -100.001])],
        ["i4", e7([32, 32])],
        ["u2", [0, 125]],
        ["u2", [3, 4]],
      ],
      corners: [
        ["i4", e7([-100, -99.9999, -100, -100.001, -100, -100, -100.001])],
        ["i4", e7([32, 32, 32.0001, 32, 32, 32.001, 32.001])],
      ],
    }),
    "texas",
  );

test("mapped equipment reads back in metres, nearest first", () => {
  const s = sample(),
    here = { lng: -100, lat: 32 };
  assert.deepEqual([...s.codes], [0, 3, 5]);
  const list = s.turbines(here, 5000);
  assert.equal(list.length, 2);
  assert.deepEqual([list[0].hub, list[0].rotor], [89, 127]);
  assert.equal(list[1].hub, 0);
  assert.equal(s.turbines(here, 5000, 1).length, 1);
  const [row] = s.panels(here, 100);
  assert.deepEqual([row.long, row.short], [90, 2.4]);
  close(row.bearing, Math.PI / 2, 1e-9);
  assert.equal(s.units(here, 100)[0].kind, "coal");
  const [first, second] = s.buildings(here, 500);
  assert.deepEqual([first.ring.length, first.height], [3, 0]);
  assert.deepEqual([second.ring.length, second.height], [4, 12.5]);
  close(second.ring[0][0], -100.001, 1e-7);
});

test("a changed or truncated file is refused", () => {
  assert.throws(
    () => new Structures(pack({ region: "miso", columns: {} }), "texas"),
  );
  assert.throws(
    () => new Structures(new Uint8Array([255, 0, 0, 0, 1]), "texas"),
  );
});

test("image tiles keep their place across files", () => {
  const tiles = tilesIn([
    pack({ tiles: [[5, 1, 2, 0, 3]] }, Buffer.from("abc")),
    pack(
      {
        tiles: [
          [6, 3, 4, 0, 1],
          [6, 3, 5, 1, 2],
        ],
      },
      Buffer.from("def"),
    ),
  ]);
  assert.equal(Buffer.from(tiles.get("5/1/2")).toString(), "abc");
  assert.equal(Buffer.from(tiles.get("6/3/5")).toString(), "ef");
  assert.equal(tiles.get("6/9/9"), undefined);
});

test("shape codes match the builder", () => {
  const source = readFileSync("scenery.py", "utf8");
  const codes = Object.fromEntries(
    [...source.match(/^CODES = \{[^}]+\}/ms)[0].matchAll(/"(\w+)": (\d)/g)].map(
      ([, name, n]) => [name, +n],
    ),
  );
  assert.equal(support(345, codes.hframe).form, "hframe");
  assert.equal(support(138, codes.lattice).form, "lattice");
  assert.equal(support(345, codes.steel).form, "steel");
  assert.equal(support(138, codes.wood).form, "wood");
  assert.equal(support(138, codes.gantry).form, "gantry");
  assert.equal(support(69, codes.pole).form, "wood");
  assert.equal(support(138, codes.pole).form, "steel");
});

test("an unmapped shape falls back to one typical for the voltage", () => {
  assert.equal(support(345, 0), spec(345));
  assert.equal(support(0, 0), spec(0));
  // One geometry per shape, however many structures use it.
  assert.equal(support(345, 3), support(345, 3));
});

test("every pair of supports can carry the same wires", () => {
  for (const kv of [0, 69, 138, 230, 345])
    for (let code = 0; code <= 6; code++) {
      const s = support(kv, code);
      assert.equal(attach(s, 3).length, 3);
      assert.equal(attach(s, 6).length, 6);
      const g = tower(s);
      g.computeBoundingBox();
      close(g.boundingBox.max.z, s.height, s.height * 0.12);
      assert.ok(g.getAttribute("color"));
    }
});

test("distant towers are simpler but just as tall", () => {
  for (const code of [1, 2, 3, 4, 5]) {
    const s = support(345, code);
    const [near, far] = [tower(s), tower(s, true)];
    for (const g of [near, far]) g.computeBoundingBox();
    const size = (g) => g.getAttribute("position").count;
    assert.ok(size(far) < size(near));
    close(far.boundingBox.max.z, near.boundingBox.max.z, 1);
  }
});

test("line structures carry the code of their own vertex", () => {
  const line = (coordinates) => ({
    type: "Feature",
    properties: { kv: 138 },
    geometry: { type: "LineString", coordinates },
  });
  const lines = [
    line([
      [-100, 30],
      [-100, 30.003],
    ]),
    line([
      [-100.01, 30],
      [-100.01, 30.003],
    ]),
  ];
  const list = towers(
    lines,
    [0, 1],
    [-100, 30],
    9000,
    10,
    (i, n) => i * 2 + n + 1,
  );
  const code = (lng, lat) =>
    list.find((t) => t.lng === lng && t.lat === lat).code;
  assert.equal(code(-100, 30.003), 2);
  assert.equal(code(-100.01, 30), 3);
});

test("turbines use recorded sizes and keep blades off the ground", () => {
  const [mast, , rotor] = turbine([5, 6, 7], 89, 127);
  assert.equal(mast.size[2], 89);
  assert.equal(rotor.size[0], 63.5);
  const [low, , wide] = turbine([0, 0, 0], 30, 150);
  assert.ok(low.size[2] > wide.size[0]);
  assert.ok(turbine([0, 0, 0], 0, 0)[0].size[2] > 60);
});

test("footprints become closed blocks facing outward", () => {
  const ring = [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ];
  const g = blocks([{ ring, base: 100, height: 8 }]);
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal");
  let roof = 0;
  for (let i = 0; i < p.count; i++) {
    if (n.getZ(i) === 1) {
      roof++;
      assert.equal(p.getZ(i), 108);
      continue;
    }
    const out = (p.getX(i) - 10) * n.getX(i) + (p.getY(i) - 5) * n.getY(i);
    assert.ok(out > 0);
  }
  assert.equal(roof, 6);
  assert.equal(g.getAttribute("base").getX(0), 100);
});

test("yard equipment stays inside the mapped outline", () => {
  for (const [long, short, kv] of [
    [300, 180, 345],
    [60, 40, 138],
    [12, 9, 0],
  ])
    for (const { at, size } of bays(long, short, kv)) {
      assert.ok(Math.abs(at[0]) + size[0] / 2 <= short / 2 + 0.01);
      assert.ok(Math.abs(at[1]) + size[1] / 2 <= long / 2 + 0.01);
    }
});
