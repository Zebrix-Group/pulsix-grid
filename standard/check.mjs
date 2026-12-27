import { statSync, readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import schema from "./twin-v1.schema.json" with { type: "json" };

const check = new Ajv2020({ strict: true }).compile(schema);
const file = process.argv[2];
if (!file || process.argv.length !== 3) {
  console.error("Use node standard/check.mjs <path-to-scene.json>");
  process.exitCode = 2;
} else {
  try {
    if (statSync(file).size > 12000000) throw Error();
    const scene = JSON.parse(readFileSync(file, "utf8"));
    if (check(scene)) console.log("Valid Pulsix Grid Twin Standard v1 scene.");
    else {
      const { instancePath, keyword } = check.errors[0];
      const section = instancePath.split("/")[1];
      const label =
        section === "site" || section === "replay" ? section : "document";
      console.error(`Invalid v1 ${label}. Check schema rule ${keyword}.`);
      process.exitCode = 1;
    }
  } catch {
    console.error("Expected a readable JSON file up to 12,000,000 bytes.");
    process.exitCode = 1;
  }
}
