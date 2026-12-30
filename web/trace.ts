import type { Feature, Position } from "geojson";
import { contains, distanceKm } from "./relations.ts";
import type { Storms } from "./weather.ts";

export type Site = { label: string; xy: Position; state: string };
export type Stop = { asset: Feature; km: number };
export type Route = {
  lines: Feature[];
  coords: Position[];
  gap: number;
  plant?: Stop;
};
export type Layers = Record<string, Feature[]>;
export const coordinates = (f: Feature) =>
  f.geometry.type === "Point" ? f.geometry.coordinates : [];
export function nearest(origin: Position, assets: Feature[], limit: number) {
  return assets
    .map((asset) => ({ asset, km: distanceKm(origin, asset) }))
    .filter((a) => a.km <= limit)
    .sort((a, b) => a.km - b.km);
}
export function stateAt(layers: Layers, xy: Position) {
  const keys =
    "-- AL AK -- AZ AR CA -- CO CT DE DC FL GA -- HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA -- RI SC SD TN TX UT VT VA WA WV WI WY".split(
      " ",
    );
  for (const f of layers.counties ?? layers.borders ?? []) {
    const g = f.geometry;
    if (
      (g.type === "Polygon" || g.type === "MultiPolygon") &&
      contains(g, xy)
    ) {
      const id =
        f.properties?.state ?? String(f.properties?.ref ?? "").slice(0, 2);
      return keys[Number(id)] ?? "";
    }
  }
  return "";
}
const endKey = (p: Position, v: number) => v + "@" + p[0] + "," + p[1];
const point = (xy: Position): Feature => ({
  type: "Feature",
  properties: {},
  geometry: { type: "Point", coordinates: xy },
});
const gap = (a: Position, b: Position) => distanceKm(a, point(b));
type Span = { f: Feature; path: Position[]; kv: number };
// Follow mapped geometry only. Never join crossing lines, rounded points or voltage changes.
export function indexSpans(lines: Feature[]) {
  const index = new Map<string, Span[]>();
  for (const f of lines) {
    if (f.geometry.type !== "LineString" || f.geometry.coordinates.length < 2)
      continue;
    const path = f.geometry.coordinates,
      kv = f.properties?.kv;
    for (const end of [path[0], path.at(-1)!]) {
      const k = endKey(end, kv);
      if (!index.has(k)) index.set(k, []);
      index.get(k)!.push({ f, path, kv });
    }
  }
  return index;
}
export function traceLines(
  station: Feature,
  index: ReturnType<typeof indexSpans>,
  plants: Feature[],
) {
  const start = coordinates(station);
  const seeds: { span: Span; km: number; origin: Position }[] = [];
  for (const [key, group] of index) {
    for (const span of group) {
      const { path } = span;
      const a = path[0],
        b = path.at(-1)!;
      if (
        key !== endKey(a, span.kv) ||
        (Math.abs(a[1] - start[1]) > 0.004 && Math.abs(b[1] - start[1]) > 0.004)
      )
        continue;
      const origin = gap(start, a) < gap(start, b) ? a : b;
      if (Math.abs(origin[1] - start[1]) > 0.004) continue;
      const km = gap(start, origin);
      if (km <= 0.35) seeds.push({ span, origin, km });
    }
  }
  const found: Route[] = [];
  const used = new Set<Feature>();
  const jobs = seeds
    .sort((a, b) => a.km - b.km)
    .map(({ span, origin, km }) => ({
      span,
      origin,
      route: { lines: [], coords: [], gap: km } as Route,
    }));
  for (let i = 0; i < jobs.length && i < 600; i++) {
    const { span, origin, route } = jobs[i];
    if (used.has(span.f)) continue;
    used.add(span.f);
    const path = span.path[0] === origin ? span.path : [...span.path].reverse();
    const end = path.at(-1)!;
    const row: Route = {
      lines: [...route.lines, span.f],
      coords: [...route.coords, ...path.slice(route.lines.length ? 1 : 0)],
      gap: route.gap,
    };
    const near = plants.filter(
      (p) => Math.abs(coordinates(p)[1] - end[1]) < 0.01,
    );
    row.plant = nearest(end, near, 1)[0];
    const next =
      span.kv > 0 && row.lines.length < 10
        ? (index.get(endKey(end, span.kv)) ?? []).filter((n) => !used.has(n.f))
        : [];
    if (row.plant || !next.length) found.push(row);
    for (const n of next) {
      const origin =
        n.path[0][0] === end[0] && n.path[0][1] === end[1]
          ? n.path[0]
          : n.path.at(-1)!;
      jobs.push({ span: n, origin, route: row });
    }
  }
  return found.sort(
    (a, b) =>
      (a.plant?.km ?? Infinity) - (b.plant?.km ?? Infinity) || a.gap - b.gap,
  );
}
function crosses(a: Position, b: Position, c: Position, d: Position) {
  const side = (u: Position, v: Position, w: Position) =>
    (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
export function exposure(
  feed: Storms | undefined,
  now: number,
  site: Position,
  station?: Feature,
  route?: Route,
) {
  if (
    !feed ||
    feed.error ||
    !Number.isFinite(feed.checked) ||
    now - feed.checked > 300000 ||
    feed.checked > now + 60000 ||
    !Array.isArray(feed.alerts)
  )
    return;
  const active = feed.alerts.filter((a) => a.sent <= now && a.expires > now);
  const hits = active.flatMap((a) => {
    const parts = new Set<string>();
    for (const polygon of a.polygons) {
      const inside = (xy: Position) =>
        contains({ type: "Polygon", coordinates: polygon }, xy);
      if (inside(site)) parts.add("site");
      if (station && inside(coordinates(station))) parts.add("station");
      if (route?.plant && inside(coordinates(route.plant.asset)))
        parts.add("plant");
      if (
        route?.coords.some(
          (p, i, line) =>
            inside(p) ||
            (i > 0 &&
              polygon.some((r) =>
                r.some((q, j) => j > 0 && crosses(line[i - 1], p, r[j - 1], q)),
              )),
        )
      )
        parts.add("line");
    }
    return parts.size ? [{ event: a.event, parts: [...parts], id: a.id }] : [];
  });
  return {
    hits,
    unmapped: active.filter((a) => !a.polygons.length).length,
    checked: feed.checked,
  };
}
