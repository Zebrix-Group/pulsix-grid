// Copy the prepared scenery beside the app under content-based names, with one
// small list of the current files per region. See scenery.py.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
const from = ".cache/scene/",
  to = "dist/assets/";
if (!existsSync(from)) process.exit(0);
const files = readdirSync(from);
const parts = (stem) =>
  files
    .filter((f) => new RegExp(`^${stem}-\\d+\\.bin$`).test(f))
    .sort()
    .map((file) => {
      const body = readFileSync(from + file);
      const hash = createHash("sha256").update(body).digest("hex").slice(0, 12);
      const name = `scene-${file.slice(0, -4)}-${hash}.bin`;
      writeFileSync(to + name, body);
      return name;
    });
const write = (region, list) =>
  Object.values(list).every((set) => set.length) &&
  writeFileSync(`${to}scene-${region}.json`, JSON.stringify(list));
for (const region of Object.keys(
  JSON.parse(readFileSync("scenes.json", "utf8")),
))
  write(
    region,
    region === "national"
      ? { world: parts("world"), ground: parts("ground-national") }
      : {
          ground: parts("ground-" + region),
          detail: parts("detail-" + region),
          structures: parts("structures-" + region),
        },
  );
