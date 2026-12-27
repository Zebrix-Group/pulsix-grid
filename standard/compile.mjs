// Build-time validation code keeps the browser free of eval and runtime dependencies.
import Ajv2020 from "ajv/dist/2020.js";
import standalone from "ajv/dist/standalone/index.js";
import { writeFileSync } from "node:fs";
import schema from "./twin-v1.schema.json" with { type: "json" };

const ajv = new Ajv2020({ strict: true, code: { source: true, esm: true } });
const source = standalone(ajv, ajv.compile(schema));
if (/require\(/.test(source))
  throw Error("Expected a self-contained browser validator");
writeFileSync(new URL("../web/twinValidator.mjs", import.meta.url), source);
