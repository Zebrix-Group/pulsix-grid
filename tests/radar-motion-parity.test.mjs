// Locks the web/radar.ts motion() semantics that the runner's Python port (intel/radar) reproduces.
import test from "node:test";
import assert from "node:assert/strict";
import { motion, width, height } from "../web/radar.ts";

function frames(dx, dy) {
  const before = new Uint8Array(width * height), now = new Uint8Array(width * height);
  for (let j = 0; j < 14; j++)
    for (let i = 0; i < 14; i++) {
      const v = (i * 7 + j * 13) % 4 ? 15 : 13; // textured: 35 dBZ cores with 30 dBZ gaps
      before[(300 + j) * width + 700 + i] = v;
      now[(300 + j + dy) * width + 700 + i + dx] = v;
    }
  return [{ at: 0, cells: before }, { at: 600000, cells: now }];
}

test("tracked cores advance one footprint bit per five minutes", () => {
  const [a, b] = frames(3, -2);
  const m = motion(a, b);
  assert.ok(m && m.tracked >= 1);
  // a core now at row 300-2, col 700+3+1 moves (+0.3, -0.2) cells per minute
  const p = (298 + 0) * width + 704;
  assert.equal(b.cells[p] >= 14, true);
  const q30 = (298 - 6) * width + 704 + 9;
  assert.ok(m.footprint[q30] & (1 << 5));
  assert.equal(m.eta[q30] > 0 && m.eta[q30] <= 30, true);
});

test("an unmatched core is held in place for every window", () => {
  const before = new Uint8Array(width * height), now = new Uint8Array(width * height);
  now[100 * width + 100] = 16;
  const m = motion({ at: 0, cells: before }, { at: 600000, cells: now });
  assert.equal(m.footprint[100 * width + 100], 63);
});

test("motion refuses scan gaps outside 10-15 minutes", () => {
  const [a, b] = frames(1, 0);
  assert.equal(motion(a, { ...b, at: 300000 }), null);
});
