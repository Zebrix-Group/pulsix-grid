// Reproject the Natural Earth relief grid (30 samples per degree) to the
// Web Mercator frames in map.ts. No tile requests or private viewport coordinates.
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
// Few distinct colors, so whole rows repeat. This halves the file.
const small = { colorType: 2, filterType: 0, deflateStrategy: 0 };
const rad = Math.PI / 180;
const merc = (lat) => Math.asinh(Math.tan(rad * lat));

/** One frame in degrees. */
async function relief(file, [west, south, east, north], height) {
  const grid = await image.readRasters({
    window: [
      (west + 180) * 30,
      (90 - north) * 30,
      (east + 180) * 30,
      (90 - south) * 30,
    ],
    samples: [0],
    interleave: true,
  });
  const png = new PNG({ width: (east - west) * 30, height });
  for (let j = 0; j < png.height; j++) {
    const lat =
      Math.atan(
        Math.sinh(
          merc(north) + ((merc(south) - merc(north)) * (j + 0.5)) / png.height,
        ),
      ) / rad;
    const row = Math.floor((north - lat) * 30);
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
  writeFileSync(`dist/assets/${file}.png`, PNG.sync.write(png, small));
}
await relief("relief", [-130, 20, -63, 55], 1360);
await relief("relief-alaska", [-180, 45, -100, 75], 1971);
await relief("relief-hawaii", [-164, 16, -151, 25], 300);
