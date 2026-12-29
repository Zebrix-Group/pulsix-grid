import type { Frame } from "./radar.ts";

export type Area = {
  /** Points in each published scan. */
  source: { width: number; height: number };
  /** The first point kept, and how many. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** The northwest corner and the degrees shown. */
  west: number;
  north: number;
  across: number;
  down: number;
};
/** Every area NOAA publishes for the 50 states, at its full detail. */
export const areas = {
  // MRMS covers 130–60°W, 20–55°N. Keep 126–66°W, 24–50°N.
  conus: {
    source: { width: 7000, height: 3500 },
    left: 400,
    top: 500,
    width: 6000,
    height: 2600,
    west: -126,
    north: 50,
    across: 60,
    down: 26,
  },
  alaska: {
    source: { width: 5000, height: 2200 },
    left: 0,
    top: 0,
    width: 5000,
    height: 2200,
    west: -176,
    north: 72,
    across: 50,
    down: 22,
  },
  // Half the spacing of the others.
  hawaii: {
    source: { width: 2600, height: 2200 },
    left: 0,
    top: 0,
    width: 2600,
    height: 2200,
    west: -164,
    north: 26,
    across: 13,
    down: 11,
  },
} satisfies Record<string, Area>;
export type AreaId = keyof typeof areas;
const block = 100;
/** Echo squares only. Levels are 0 for none, otherwise 3 × dBZ + 1. */
export type Echo = { index: Uint16Array; data: Uint8Array };
export const level = (dbz: number) =>
  dbz < 0 ? 0 : Math.min(255, Math.round(dbz * 3) + 1);

/** Undo the PNG row filters for 16-bit samples, in place. */
export function unfilter(rows: Uint8Array, stride: number, height: number) {
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1),
      up = at - stride - 1,
      kind = rows[at];
    if (kind > 4) throw Error("Unknown radar filter");
    if (!kind) continue;
    for (let i = 1; i <= stride; i++) {
      const a = i > 2 ? rows[at + i - 2] : 0,
        b = y ? rows[up + i] : 0;
      let add = kind === 1 ? a : kind === 2 ? b : (a + b) >> 1;
      if (kind === 4) {
        const c = y && i > 2 ? rows[up + i - 2] : 0,
          p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[at + i] = (rows[at + i] + add) & 255;
    }
  }
}

/**
 * Split a scan into the 0.04° peak grid for the exposure analysis, on the same
 * 5 dBZ bins as before, and the full-resolution echo squares for display.
 */
export function grids(rows: Uint8Array, area: Area = areas.conus) {
  const { source, width, height } = area,
    across = width / block;
  const stride = source.width * 2;
  if (rows.length !== (stride + 1) * source.height)
    throw Error("Invalid radar size");
  unfilter(rows, stride, area.top + height);
  const cells = new Uint8Array((width * height) / 16);
  const index: number[] = [],
    squares: Uint8Array[] = [];
  for (let n = 0; n < across * (height / block); n++) {
    const square = new Uint8Array(block * block);
    const left = (n % across) * block,
      top = Math.floor(n / across) * block;
    let seen = false;
    for (let j = 0; j < block; j++) {
      const row = (area.top + top + j) * (stride + 1) + 1;
      for (let i = 0; i < block; i++) {
        const k = row + 2 * (area.left + left + i);
        const dbz = (rows[k] * 256 + rows[k + 1] - 9990) / 10;
        if (dbz > 100) throw Error("Unknown reflectivity");
        if (dbz < -30) continue;
        const cell =
          Math.floor((top + j) / 4) * (width / 4) + Math.floor((left + i) / 4);
        const bin = Math.min(22, Math.floor((dbz + 35) / 5));
        if (bin > cells[cell]) cells[cell] = bin;
        square[j * block + i] = level(dbz);
        if (dbz >= 3) seen = true;
      }
    }
    if (seen) {
      index.push(n);
      squares.push(square);
    }
  }
  const data = new Uint8Array(squares.length * block * block);
  squares.forEach((s, i) => data.set(s, i * s.length));
  return { cells, echo: { index: Uint16Array.from(index), data } };
}

/** Write one scan's squares into a reusable full grid. */
export function spread(
  { index, data }: Echo,
  out: Uint8Array,
  width: number = areas.conus.width,
) {
  const across = width / block;
  out.fill(0);
  index.forEach((n, s) => {
    const start = Math.floor(n / across) * block * width + (n % across) * block;
    for (let j = 0; j < block; j++)
      out.set(
        data.subarray((s * block + j) * block, (s * block + j + 1) * block),
        start + j * width,
      );
  });
  return out;
}

/** Decode the body served by radar.py. */
export async function decode(
  body: ArrayBuffer,
  area: AreaId = "conus",
): Promise<Frame> {
  const view = new DataView(body);
  if (body.byteLength < 9 || view.getUint32(0) !== 0x4d524d53)
    throw Error("Invalid radar scan");
  const rows = new Blob([body.slice(8)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  return {
    at: view.getUint32(4) * 1000,
    ...grids(
      new Uint8Array(await new Response(rows).arrayBuffer()),
      areas[area],
    ),
  };
}
