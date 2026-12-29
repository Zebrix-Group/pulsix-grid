// Copy the prepared scenery beside the app under content-based names, with one
// small list of the current files. See scenery.py.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
const from = ".cache/scene/",
  to = "dist/assets/";
if (!existsSync(from + "structures-texas.bin")) process.exit(0);
const copy = (file) => {
  const body = readFileSync(from + file);
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 12);
  const name = `scene-${file.slice(0, -4)}-${hash}.bin`;
  writeFileSync(to + name, body);
  return name;
};
const parts = (stem) =>
  readdirSync(from)
    .filter((f) => new RegExp(`^${stem}-\\d+\\.bin$`).test(f))
    .sort()
    .map(copy);
writeFileSync(
  to + "scene-texas.json",
  JSON.stringify({
    ground: parts("ground-texas"),
    detail: parts("detail-texas"),
    structures: copy("structures-texas.bin"),
  }),
);
