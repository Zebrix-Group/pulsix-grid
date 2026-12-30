import type { Feature, Position, Polygon, MultiPolygon } from "geojson";
import type { Directory } from "./utilityData.ts";
import { evidence, filedOwner } from "./utilityEvidence.ts";

export type Kind = "utility" | "plants" | "lines" | "stations" | "twins";
export type Node = { layer: Kind; ref: string; name: string };
export type Edge = Node & { detail: string; distance?: number };
export type Catalog = {
  release?: string;
  profiles: Record<string, [string, number, number]>;
  reports: Record<string, [string, number | null]>;
};
export type Building = { key: string; origin: Position; name: string };

// A map-only installation can still follow unambiguous connection reports.
export function fromDirectory(data: Directory): Catalog {
  const profiles: Catalog["profiles"] = {},
    reports: Catalog["reports"] = {};
  const seen = new Set<string>();
  for (const [key, p] of Object.entries(data.profiles)) {
    profiles[key] = [p.name, 0, p.programs.length];
    for (const [id, , , , kv] of p.connections ?? []) {
      if (seen.has(String(id))) delete reports[id];
      else reports[id] = [key, kv];
      seen.add(String(id));
    }
  }
  return { profiles, reports };
}

export function contains(shape: Polygon | MultiPolygon, [x, y]: Position) {
  function ring(points: Position[]) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [a, b] = points[i],
        [c, d] = points[j];
      if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b))
        inside = !inside;
    }
    return inside;
  }
  return (
    shape.type === "Polygon" ? [shape.coordinates] : shape.coordinates
  ).some(([outer, ...holes]) => outer && ring(outer) && !holes.some(ring));
}

// Short distances on the local tangent plane. A line's midpoint can be many miles
// from the nearest span, so project onto each finite segment instead.
export function distanceKm(
  origin: Position,
  feature: Feature,
  closest?: Position,
) {
  const g = feature.geometry;
  if (g.type !== "Point" && g.type !== "LineString") return Infinity;
  const scale = 111.195,
    mx = scale * Math.cos((origin[1] * Math.PI) / 180);
  const vertices = g.type === "Point" ? [g.coordinates] : g.coordinates;
  let best = Infinity,
    ax = 0,
    ay = 0;
  for (let i = 0; i < vertices.length; i++) {
    const [lon, lat] = vertices[i];
    const bx = (((lon - origin[0] + 540) % 360) - 180) * mx,
      by = (lat - origin[1]) * scale;
    const dx = bx - ax,
      dy = by - ay;
    const u =
      i === 0 || Math.abs(dx) > 180 * mx
        ? 1
        : Math.max(
            0,
            Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)),
          );
    const x = ax + dx * u,
      y = ay + dy * u;
    if (x * x + y * y < best) {
      best = x * x + y * y;
      if (closest) {
        closest[0] = ((origin[0] + x / mx + 540) % 360) - 180;
        closest[1] = origin[1] + y / scale;
      }
    }
    ax = bx;
    ay = by;
  }
  return Math.sqrt(best);
}
export const assetNode = (layer: Kind, f: Feature): Node => {
  const p = f.properties!;
  return {
    layer,
    ref: String(p.ref),
    name: p.name || (layer === "lines" ? "Line " : "Substation ") + p.ref,
  };
};
export const voltage = (n?: number | null) => (n ? " · " + n + " kV" : "");
export function links(
  node: Node,
  layers: Record<string, Feature[]>,
  catalog: Catalog,
  twins: Building[],
) {
  const reported: Edge[] = [],
    nearby: Edge[] = [];
  const { ref, layer } = node;
  const utility = (id: string, detail: string) => {
    const profile = catalog.profiles[id];
    if (profile)
      reported.push({ ref: id, layer: "utility", name: profile[0], detail });
  };
  const find = (k: Kind, id: string) =>
    layers[k]?.find((f) => String(f.properties?.ref) === id);
  if (layer === "utility") {
    for (const entry of evidence) {
      if (entry.utility !== ref) continue;
      const kind = entry.kind === "Line" ? "lines" : "stations";
      for (const id of entry.refs) {
        const feature = find(kind, id),
          p = feature?.properties;
        if (feature && p && filedOwner(kind, id, p.name, p.kv) === entry)
          reported.push({
            ...assetNode(kind, feature),
            detail: entry.reference + " · " + entry.owner,
          });
      }
    }
    for (const f of layers.plants ?? []) {
      const row = catalog.reports[f.properties!.ref];
      if (row?.[0] === ref)
        reported.push({
          ...assetNode("plants", f),
          detail: "System report · 2025" + voltage(row[1]),
        });
    }
    return { reported, nearby };
  }
  const feature = find(layer, ref);
  if (layer === "plants" && feature) {
    const row = catalog.reports[ref];
    if (row) utility(row[0], "Reported system owner · 2025" + voltage(row[1]));
  } else if (feature?.properties) {
    const p = feature.properties,
      entry = filedOwner(layer, ref, p.name, p.kv);
    if (entry?.utility)
      utility(entry.utility, entry.reference + " · " + entry.owner);
  }
  const origin =
    layer === "twins"
      ? twins.find((t) => t.key === ref)?.origin
      : feature?.geometry.type === "Point"
        ? feature.geometry.coordinates
        : undefined;
  for (const kind of ["stations", "lines", "plants", "twins"] as const) {
    if (kind === layer || (kind === "lines" && !origin)) continue;
    const matches: Edge[] = [];
    function consider(f: Feature, target: Node, kv?: number) {
      const distance = origin
        ? distanceKm(origin, f)
        : feature && f.geometry.type === "Point"
          ? distanceKm(f.geometry.coordinates, feature)
          : Infinity;
      if (distance <= 25)
        matches.push({
          ...target,
          distance,
          detail:
            (distance < 0.05 ? "<0.1" : distance.toFixed(1)) +
            " km" +
            voltage(kv),
        });
    }
    if (kind === "twins") {
      for (const t of twins)
        consider(
          {
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: t.origin },
          },
          { layer: kind, ref: t.key, name: t.name },
        );
    } else
      for (const f of layers[kind] ?? [])
        consider(f, assetNode(kind, f), f.properties?.kv);
    nearby.push(
      ...matches.sort((a, b) => a.distance! - b.distance!).slice(0, 2),
    );
  }
  return { reported, nearby: nearby.sort((a, b) => a.distance! - b.distance!) };
}
