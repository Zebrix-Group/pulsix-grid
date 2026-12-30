import type { Grid } from "./model.ts";
import { profiles } from "./region.ts";
const base = import.meta.env.BASE_URL;
export async function fetchGrid(region: keyof typeof profiles) {
  const response = await fetch(base + `data/${region}.json`);
  if (!response.ok) throw Error();
  const grid = (await response.json()) as Grid & {
    chunks?: string[];
    region: string;
  };
  if (grid.region !== profiles[region].region) throw Error();
  if (grid.roadChunks) grid.layers.roads = [];
  if (grid.chunks) {
    const parts = await Promise.all(
      grid.chunks.map(async (name) => {
        if (!/^osm-[0-9a-f]{12}\.json$/.test(name)) throw Error();
        const res = await fetch(base + "data/" + name);
        if (!res.ok) throw Error();
        return res.json();
      }),
    );
    grid.layers.lines = parts.flatMap((x) => x.lines);
    grid.layers.stations = parts.flatMap((x) => x.stations);
    if (
      grid.layers.lines.length !== grid.counts.lines ||
      grid.layers.stations.length !== grid.counts.stations
    )
      throw Error();
  }
  return grid;
}
