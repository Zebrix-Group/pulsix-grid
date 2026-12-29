// Pack the prepared AWS Terrain Tiles into one PNG per region. The viewer loads
// the whole file, so no request can reveal where a visitor is looking.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
const scenes = JSON.parse(readFileSync("scenes.json", "utf8"));
// Hosted responses stay below the function payload limit after base64.
const limit = 4_200_000;

for (const [region, frame] of Object.entries(scenes)) {
  if (!frame.z) continue;
  const file = (i, j) =>
    `.cache/elevation-${frame.z}-${frame.x + i}-${frame.y + j}.png`;
  if (!existsSync(file(0, 0))) continue;
  const width = frame.width * 256;
  const metres = new Float32Array(width * frame.height * 256);
  for (let j = 0; j < frame.height; j++)
    for (let i = 0; i < frame.width; i++) {
      const tile = PNG.sync.read(readFileSync(file(i, j)));
      if (tile.width !== 256 || tile.height !== 256)
        throw Error("Elevation tile size changed");
      for (let y = 0; y < 256; y++)
        for (let x = 0; x < 256; x++) {
          const a = 4 * (y * 256 + x);
          // The sea floor is drawn at sea level.
          metres[(j * 256 + y) * width + i * 256 + x] = Math.max(
            0,
            tile.data[a] * 256 +
              tile.data[a + 1] +
              tile.data[a + 2] / 256 -
              32768,
          );
        }
    }
  // Two-metre steps, or coarser where a mountainous market would not fit.
  for (const step of [2, 4, 8]) {
    const out = new PNG({ width, height: frame.height * 256, colorType: 2 });
    metres.forEach((m, k) => {
      const v = 32768 + step * Math.round(m / step);
      out.data.set([v >> 8, v & 255, 0, 255], 4 * k);
    });
    const body = PNG.sync.write(out, {
      colorType: 2,
      deflateLevel: 9,
      deflateStrategy: 0,
      filterType: 4, // Slopes predict well from their neighbors.
    });
    if (body.length > limit) {
      if (step === 8) throw Error("Reduce the terrain frame of " + region);
      continue;
    }
    writeFileSync(`dist/assets/elevation-${region}.png`, body);
    console.log("Terrain", region, step + " m", body.length >> 10, "kB");
    break;
  }
}
