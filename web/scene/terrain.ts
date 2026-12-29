import type { RequestParameters } from "maplibre-gl";

/** Vertical exaggeration shared by the ground and everything standing on it. */
export const relief = 3;
// Must match elevation.mjs.
export const frame = { x: 25, y: 49, z: 7 };
export const tiles = 7;

export function mercator(lng: number, lat: number) {
  return [
    (lng + 180) / 360,
    (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2,
  ] as const;
}

/** One fixed elevation grid. Lookups never leave the browser. */
export class Elevation {
  private heights: Float32Array;
  private width: number;
  private height: number;
  private origin: { x: number; y: number; z: number };
  private cell: number;
  constructor(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    origin: { x: number; y: number; z: number },
    cell = 256,
  ) {
    if (rgba.length !== width * height * 4) throw Error("Invalid elevation");
    this.heights = new Float32Array(width * height);
    for (let i = 0; i < this.heights.length; i++)
      this.heights[i] = rgba[4 * i] * 256 + rgba[4 * i + 1] - 32768;
    this.width = width;
    this.height = height;
    this.origin = origin;
    this.cell = cell;
  }
  private world(mx: number, my: number) {
    const n = 2 ** this.origin.z;
    const x = (mx * n - this.origin.x) * this.cell - 0.5;
    const y = (my * n - this.origin.y) * this.cell - 0.5;
    const a = Math.max(0, Math.min(this.width - 1, x));
    const b = Math.max(0, Math.min(this.height - 1, y));
    const i = Math.min(this.width - 2, Math.floor(a));
    const j = Math.min(this.height - 2, Math.floor(b));
    const u = a - i,
      v = b - j,
      k = j * this.width + i,
      h = this.heights;
    return (
      (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) +
      (h[k + this.width] * (1 - u) + h[k + this.width + 1] * u) * v
    );
  }
  at(lng: number, lat: number) {
    return this.world(...mercator(lng, lat));
  }
  /** 1 inside the frame, easing to 0 at its edge so the land has no cliff. */
  private inside(mx: number, my: number) {
    const n = 2 ** this.origin.z;
    const x = mx * n - this.origin.x,
      y = my * n - this.origin.y;
    const edge = Math.min(
      x,
      y,
      this.width / this.cell - x,
      this.height / this.cell - y,
    );
    const t = Math.max(0, Math.min(1, edge / 0.9));
    return t * t * (3 - 2 * t);
  }
  /** Terrarium-encoded pixels for any map tile, interpolated from the grid. */
  tile(z: number, x: number, y: number, size = 256) {
    const data = new Uint8ClampedArray(size * size * 4);
    const n = 2 ** z;
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const mx = (x + (i + 0.5) / size) / n,
          my = (y + (j + 0.5) / size) / n;
        const h = this.world(mx, my);
        const v = (h > 4 ? 4 + (h - 4) * this.inside(mx, my) : h) + 32768;
        const k = 4 * (j * size + i);
        data[k] = v >> 8;
        data[k + 1] = v & 255;
        data[k + 2] = (v % 1) * 256;
        data[k + 3] = 255;
      }
    return data;
  }
}

/** West, south, east, north of the packed tiles. */
export const bounds = ((): [number, number, number, number] => {
  const n = 2 ** frame.z;
  const lng = (x: number) => (x / n) * 360 - 180;
  const lat = (y: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [
    lng(frame.x),
    lat(frame.y + tiles),
    lng(frame.x + tiles),
    lat(frame.y),
  ];
})();

/** Load the whole state at once. Returns null when it was not prepared. */
export async function loadElevation(url: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const image = await createImageBitmap(await response.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const side = tiles * 256;
    if (image.width !== side || image.height !== side) return null;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = side;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    return new Elevation(
      ctx.getImageData(0, 0, side, side).data,
      side,
      side,
      frame,
    );
  } catch {
    return null;
  }
}

export function protocol(grid: Elevation) {
  return async ({ url }: RequestParameters) => {
    const [z, x, y] = url.split("://")[1].split("/").map(Number);
    return {
      data: await createImageBitmap(
        new ImageData(grid.tile(z, x, y), 256, 256),
        { colorSpaceConversion: "none", premultiplyAlpha: "none" },
      ),
    };
  };
}
