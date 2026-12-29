// Pack the prepared AWS Terrain Tiles into one PNG per region. The viewer loads
// the whole file, so no request can reveal where a visitor is looking.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
// Must match web/scene/terrain.ts and ELEVATION in prepare.py.
const frame = { x: 25, y: 49, z: 7 },
  tiles = 7;
const file = (x, y) => `.cache/elevation-${frame.z}-${x}-${y}.png`;
if (!existsSync(file(frame.x, frame.y))) process.exit(0);
const side = tiles * 256;
const out = new PNG({ width: side, height: side, colorType: 2 });
for (let j = 0; j < tiles; j++)
  for (let i = 0; i < tiles; i++) {
    const tile = PNG.sync.read(readFileSync(file(frame.x + i, frame.y + j)));
    if (tile.width !== 256 || tile.height !== 256)
      throw Error("Elevation tile size changed");
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        const a = 4 * (y * 256 + x),
          b = 4 * ((j * 256 + y) * side + i * 256 + x);
        const metres =
          tile.data[a] * 256 +
          tile.data[a + 1] +
          tile.data[a + 2] / 256 -
          32768;
        // Two-metre steps, sea floor drawn at sea level.
        const v = 32768 + 2 * Math.round(Math.max(0, metres) / 2);
        out.data.set([v >> 8, v & 255, 0, 255], b);
      }
  }
writeFileSync(
  "dist/assets/elevation-texas.png",
  PNG.sync.write(out, { colorType: 2, deflateLevel: 9 }),
);
