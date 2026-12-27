import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import schema from "../standard/twin-v1.schema.json" with { type: "json" };
import { exampleTwin } from "../standard/example.ts";
import { parseTwin, TwinFormatError } from "../web/model.ts";
const validate = new Ajv2020({ strict: true }).compile(schema);

test("v1 preserves geometry and simulated lanes from a legacy scene", () => {
  const v1 = exampleTwin();
  assert.equal(validate(v1), true);
  const t = parseTwin(v1);
  assert.deepEqual(t.heights, [9]);
  assert.equal(t.geometry.coordinates[0][0].length, 5);
  assert.equal(t.lanes.shifted[15], 37);
  assert.equal(t.trees[0][2], 3);
  const { site, replay } = v1;
  assert.deepEqual(parseTwin({ site, replay, customMetadata: true }), t);
  assert.equal(validate({ site }), false);
  delete v1.replay;
  delete v1.site.trees;
  delete v1.site.parcels;
  assert.equal(validate(v1), true);
  assert.deepEqual(parseTwin(v1).lanes, {});
});

test("versioned scenes reject incompatible or private fields at both boundaries", () => {
  for (const change of [
    (d) => (d.twinVersion = 2),
    (d) => (d.twinVersion = null),
    (d) => (d.twinVersion = "1"),
    (d) => (d.site.key = "meter:1"),
    (d) => (d.site.name = "  "),
    (d) => (d.site.origin.longitude = -181),
    (d) => (d.site.origin.latitude = 86),
    (d) => (d.site.origin.crs = "unknown"),
    (d) => (d.site.footprints = []),
    (d) => (d.site.footprints[0].height = 0),
    (d) => (d.site.footprints[0].ring.length = 2),
    (d) => (d.site.footprints[0].ring[0] = [0, 0, 9]),
    (d) => (d.site.parcels[0][0][0] = -50001),
    (d) => (d.site.trees = [[0, 0]]),
    (d) => (d.site.trees[0][2] = 16),
    (d) => (d.replay.lanes = {}),
    (d) => (d.replay.lanes.baseline.kw = []),
    (d) => (d.replay.lanes.baseline.kw = [null]),
    (d) => (d.replay.lanes.baseline.kw = Array(8785).fill(0)),
    (d) => (d.replay.lanes["bad lane"] = { kw: [1] }),
    (d) => (d.meter = {}),
    (d) => (d.site.credentials = "private-canary"),
    (d) => (d.replay.lanes.baseline.quality = "measured"),
  ]) {
    const doc = exampleTwin();
    change(doc);
    assert.equal(validate(doc), false, String(change));
    assert.throws(() => parseTwin(doc), TwinFormatError, String(change));
  }
});

test("the bundled validator is self-contained under the hosted content policy", () => {
  const source = readFileSync(
    new URL("../web/twinValidator.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /\b(?:require|eval|Function)\s*\(/);
});
test("CLI generates a new file only, validates locally and redacts errors", () => {
  const cwd = mkdtempSync(join(tmpdir(), "pulsix-twin-"));
  try {
    const example = resolve("standard/example.mjs"),
      check = resolve("standard/check.mjs");
    const file = join(cwd, "scene.json");
    execFileSync(process.execPath, [example], { cwd });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), exampleTwin());
    execFileSync(process.execPath, [check, file], { cwd });
    writeFileSync(
      file,
      JSON.stringify({ ...exampleTwin(), extra: "private-canary" }),
    );
    assert.notEqual(spawnSync(process.execPath, [example], { cwd }).status, 0);
    const invalid = spawnSync(process.execPath, [check, file], {
      cwd,
      encoding: "utf8",
    });
    assert.equal(invalid.status, 1);
    assert.doesNotMatch(invalid.stderr, /private-canary/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
