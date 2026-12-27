// Reproject the Natural Earth relief grid (30 samples per degree) to the
// Web Mercator frame in map.ts. No tile requests or private viewport coordinates.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fromArrayBuffer } from "geotiff";
import { unzipSync } from "fflate";
import { PNG } from "pngjs";
const zip = ".cache/terrain.zip";
if (!existsSync(zip)) process.exit(0);
const data = unzipSync(readFileSync(zip))["SR_50M.tif"];
const image = await (await fromArrayBuffer(data.buffer)).getImage();
if (image.getWidth() !== 10800 || image.getHeight() !== 5400)
  throw Error("Natural Earth grid changed");
const grid = await image.readRasters({
  window: [1740, 1050, 3150, 2100],
  samples: [0],
  interleave: true,
});
const rad = Math.PI / 180;
const merc = (lat) => Math.asinh(Math.tan(rad * lat));
const png = new PNG({ width: 1410, height: 1360 });
for (let j = 0; j < png.height; j++) {
  const lat =
    Math.atan(
      Math.sinh(merc(55) + ((merc(20) - merc(55)) * (j + 0.5)) / png.height),
    ) / rad;
  const row = Math.floor((55 - lat) * 30);
  for (let i = 0; i < png.width; i++) {
    const val = grid[row * png.width + i];
    const intensity = Math.max(0, Math.min(40, 12 + (val - 206) * 0.46));
    const k = 4 * (png.width * j + i);
    png.data.set(
      [intensity, intensity * 1.45 + 5, intensity * 1.35 + 5, 255],
      k,
    );
  }
}
writeFileSync("dist/assets/relief.png", PNG.sync.write(png));
