// Dumps web/radar.ts motion() output for two raw 1500x650 bin grids (parity check with intel/radar).
import { readFileSync, writeFileSync } from "node:fs";
import { motion } from "../web/radar.ts";
const [a, b, out] = process.argv.slice(2);
const prev = { at: 0, cells: new Uint8Array(readFileSync(a)) };
const now = { at: 600000, cells: new Uint8Array(readFileSync(b)) };
const m = motion(prev, now);
writeFileSync(out + ".fp", Buffer.from(m.footprint));
writeFileSync(out + ".eta", Buffer.from(m.eta));
console.log(JSON.stringify({ tracked: m.tracked }));
