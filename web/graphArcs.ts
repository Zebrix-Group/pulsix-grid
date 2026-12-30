import type { Feature, Position } from "geojson";
import type { Directory, Profile } from "./utilityData.ts";
import { middle } from "./globe/columns.ts";
import {
  distanceKm,
  type Node,
  type Edge,
  type Building,
} from "./relations.ts";

export type XY = [number, number];
export type Arc = {
  start: XY;
  end: XY;
  target: Edge;
  kind: "report" | "nearby" | "overlap";
};
export function graphArcs(
  root: Node,
  layers: Record<string, Feature[]>,
  twins: Building[],
  directory: Directory,
  shape: Profile["territory"],
  reported: Edge[],
  nearby: Edge[],
  overlaps: Edge[],
) {
  const arcs: Arc[] = [];
  const wanted = new Set(
    [root, ...reported, ...nearby, ...overlaps].map(
      (n) => n.layer + ":" + n.ref,
    ),
  );
  const assets = new Map<string, Feature>();
  for (const layer of ["plants", "stations", "lines"]) {
    for (const f of layers[layer] ?? []) {
      const k = layer + ":" + f.properties?.ref;
      if (wanted.has(k)) assets.set(k, f);
    }
  }
  function position(n: Node, from?: XY): XY | undefined {
    if (n.layer === "utility") {
      const profile = directory.profiles[n.ref];
      const p =
        profile &&
        middle(directory, profile, n === root ? shape : profile.territory);
      return p ? [p[0], p[1]] : undefined;
    }
    if (n.layer === "twins") {
      const p = twins.find((t) => t.key === n.ref)?.origin;
      return p ? [p[0], p[1]] : undefined;
    }
    const f = assets.get(n.layer + ":" + n.ref);
    if (!f) return;
    const g = f.geometry;
    let p: Position | undefined;
    if (g.type === "Point") p = g.coordinates;
    if (g.type === "LineString") {
      if (from) {
        p = [];
        if (!Number.isFinite(distanceKm(from, f, p))) return;
      } else p = g.coordinates[Math.floor(g.coordinates.length / 2)];
    }
    return p ? [p[0], p[1]] : undefined;
  }
  const origin = position(root);
  if (!origin) return arcs;
  for (const [kind, list] of [
    ["overlap", overlaps],
    ["nearby", nearby],
    ["report", reported],
  ] as const) {
    for (const target of list) {
      const end = position(target, origin);
      const start =
        root.layer === "lines" && end ? position(root, end) : origin;
      if (start && end && [...start, ...end].every(Number.isFinite))
        arcs.push({ start, end, target, kind });
    }
  }
  return arcs;
}
