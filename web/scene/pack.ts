import type { RequestParameters } from "maplibre-gl";

// Files written by scenery.py. The viewer loads each one whole, so no request
// can reveal where a visitor is looking.
export type Manifest = {
  ground: string[];
  detail: string[];
  structures: string[];
};
export type GlobeManifest = { world: string[]; ground: string[] };
const name = /^scene-[a-z0-9-]+\.bin$/;
export async function loadManifest<T extends Record<string, string[]>>(
  base: string,
  region: string,
): Promise<T | null> {
  try {
    const response = await fetch(`${base}scene-${region}.json`);
    if (!response.ok) return null;
    const m = (await response.json()) as T;
    return Object.values(m)
      .flat()
      .every((f) => name.test(f))
      ? m
      : null;
  } catch {
    return null;
  }
}

/** Split a file into its JSON header and the bytes after it. */
export function open<T>(bytes: Uint8Array) {
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  if (size + 4 > bytes.length) throw Error("Invalid scenery");
  return {
    header: JSON.parse(
      new TextDecoder().decode(bytes.subarray(4, 4 + size)),
    ) as T,
    payload: bytes.subarray(4 + size),
  };
}
async function read(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw Error("Missing scenery");
  return new Uint8Array(await response.arrayBuffer());
}

/** Image tiles keyed by "z/x/y". */
export type Tiles = Map<string, Uint8Array>;
export function tilesIn(files: Uint8Array[]): Tiles {
  const out: Tiles = new Map();
  for (const file of files) {
    const { header, payload } = open<{ tiles: number[][] }>(file);
    for (const [z, x, y, at, size] of header.tiles)
      out.set([z, x, y].join("/"), payload.subarray(at, at + size));
  }
  return out;
}
export async function loadTiles(base: string, files: string[]) {
  return tilesIn(await Promise.all(files.map((f) => read(base + f))));
}
/** Serve packed tiles to MapLibre. Anything not packed is clear. */
export function imagery(tiles: Tiles) {
  return async ({ url }: RequestParameters) => {
    const body = tiles.get(url.split("://")[1]);
    return {
      data: await createImageBitmap(
        body ? new Blob([body as BlobPart]) : new ImageData(1, 1),
      ),
    };
  };
}

type Column = Int32Array | Uint16Array | Uint8Array;
type Layout = Record<string, [string, number, number][]>;
const kinds = { i4: Int32Array, u2: Uint16Array, u1: Uint8Array };
export type Spot = { lng: number; lat: number };
export type Box = Spot & { long: number; short: number; bearing: number };

/** Mapped equipment for the whole state, kept as typed columns. */
export class Structures {
  /** Shape code for each line vertex, in bundle order. */
  readonly codes: Uint8Array;
  private columns: Record<string, Column[]> = {};
  private starts: Uint32Array;
  constructor(bytes: Uint8Array, region: string) {
    const { header, payload } = open<{ region: string; columns: Layout }>(
      bytes,
    );
    if (header.region !== region) throw Error("Unexpected region");
    // Typed views need an aligned start.
    const { buffer } = payload.slice();
    for (const [key, list] of Object.entries(header.columns))
      this.columns[key] = list.map(([type, at, count]) => {
        const Kind = kinds[type as keyof typeof kinds];
        return new Kind(buffer, at, count);
      });
    this.codes = this.columns.codes[0] as Uint8Array;
    const counts = this.columns.buildings[3];
    this.starts = new Uint32Array(counts.length + 1);
    counts.forEach((n, i) => (this.starts[i + 1] = this.starts[i] + n));
  }
  /** Rows within a radius in metres, nearest first. */
  private near<T extends Spot>(
    key: string,
    at: Spot,
    radius: number,
    limit: number,
    row: (columns: Column[], i: number, spot: Spot) => T,
  ) {
    const columns = this.columns[key],
      [x, y] = columns;
    const my = 111320,
      mx = my * Math.cos((at.lat * Math.PI) / 180);
    const found: [number, number][] = [];
    for (let i = 0; i < x.length; i++) {
      const b = (y[i] / 1e7 - at.lat) * my;
      if (Math.abs(b) > radius) continue;
      const d = Math.hypot((x[i] / 1e7 - at.lng) * mx, b);
      if (d <= radius) found.push([d, i]);
    }
    return found
      .sort((a, b) => a[0] - b[0])
      .slice(0, limit)
      .map(([, i]) => row(columns, i, { lng: x[i] / 1e7, lat: y[i] / 1e7 }));
  }
  /** Hub and rotor are 0 where nobody has recorded them. */
  turbines(at: Spot, radius: number, limit = 1500) {
    return this.near("turbines", at, radius, limit, (c, i, spot) => ({
      ...spot,
      hub: c[2][i] / 10,
      rotor: c[3][i] / 10,
    }));
  }
  private boxes(key: string, at: Spot, radius: number, limit: number) {
    return this.near(key, at, radius, limit, (c, i, spot): Box => ({
      ...spot,
      long: c[2][i] / 10,
      short: c[3][i] / 10,
      bearing: (c[4][i] / 256) * Math.PI,
    }));
  }
  panels(at: Spot, radius: number, limit = 9000) {
    return this.boxes("panels", at, radius, limit);
  }
  yards(at: Spot, radius: number, limit = 400) {
    return this.boxes("yards", at, radius, limit);
  }
  transformers(at: Spot, radius: number, limit = 600) {
    return this.near("transformers", at, radius, limit, (_, __, spot) => spot);
  }
  units(at: Spot, radius: number, limit = 200) {
    return this.near("units", at, radius, limit, (c, i, spot) => ({
      ...spot,
      kind: ([, "nuclear", "coal", "gas"] as const)[c[2][i] as 1 | 2 | 3],
    }));
  }
  rounds(at: Spot, radius: number, limit = 600) {
    return this.near("rounds", at, radius, limit, (c, i, spot) => ({
      ...spot,
      radius: c[2][i] / 10,
      cooling: !!c[3][i],
    }));
  }
  /** Height is 0 where none is recorded. */
  buildings(at: Spot, radius: number, limit = 3000) {
    const [x, y] = this.columns.corners;
    return this.near("buildings", at, radius, limit, (c, i, spot) => {
      const ring: [number, number][] = [];
      for (let k = this.starts[i]; k < this.starts[i + 1]; k++)
        ring.push([x[k] / 1e7, y[k] / 1e7]);
      return { ...spot, height: c[2][i] / 10, ring };
    });
  }
}
export async function loadStructures(
  base: string,
  files: string[],
  region: string,
) {
  const parts = await Promise.all(files.map((f) => read(base + f)));
  const body = new Response(
    new Blob(parts as BlobPart[])
      .stream()
      .pipeThrough(new DecompressionStream("gzip")),
  );
  return new Structures(new Uint8Array(await body.arrayBuffer()), region);
}
