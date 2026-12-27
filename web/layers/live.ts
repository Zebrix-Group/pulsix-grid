import type { Feeds } from "../model.ts";
import { label, priceAt, zones } from "../model.ts";
import { profile, market, spreadId, regional, hourly } from "../region.ts";
import {
  parseLayer,
  shape,
  validateMetadata,
  maxLayers,
  type Metadata,
  type Geometry,
  type LayerFeature,
  type Entry,
  type FeatureLayer,
} from "./sdk.ts";

/** Reviewed synchronous projections of the host's public data, never user-supplied code. */
export type LiveAdapter = {
  metadata: Metadata;
  geometry: Geometry["type"];
  read(
    feeds: Readonly<Feeds>,
  ): { asOf: string; features: LayerFeature[] } | null;
};

export const priceSpread: LiveAdapter = {
  metadata: {
    id: spreadId,
    title: market + " price spread",
    unit: "$/MWh",
    color: "#ff9880",
    source:
      market + " · regional RT minus day-ahead, approximate label positions",
    license: regional ? market + " public data" : "ERCOT Terms of Use",
    observation: "inferred",
    freshForMinutes: 25,
  },
  geometry: "Point",
  read(feeds) {
    const series = feeds.prices?.series;
    const end = series?.rt.at(-1)?.[0];
    if (!end || feeds.prices?.error || !series?.da) return null;
    const features: LayerFeature[] = [];
    for (const zone of zones) {
      const [rt, da] = priceAt(series, end, zone);
      const coords = (profile.anchors as Record<string, number[]>)[zone];
      if (
        rt == null ||
        da == null ||
        !Number.isFinite(rt) ||
        !Number.isFinite(da) ||
        !coords
      )
        continue;
      features.push({
        id: zone.toLowerCase(),
        label: label(zone) + (regional ? " hub" : " region"),
        value: Math.round((rt - da) * 100) / 100,
        geometry: { type: "Point", coordinates: [coords[0], coords[1]] },
      });
    }
    return features.length
      ? { asOf: new Date(end).toISOString().replace(".000Z", "Z"), features }
      : null;
  },
};

export const adapters: LiveAdapter[] = hourly ? [] : [priceSpread];

export function registerAdapter(
  entries: Entry[],
  adapter: LiveAdapter,
): Entry[] {
  const meta = adapter.metadata;
  validateMetadata(meta);
  if (
    entries.length >= maxLayers ||
    entries.some((e) => e.layer.id === meta.id) ||
    !["Point", "LineString", "Polygon"].includes(adapter.geometry) ||
    typeof adapter.read !== "function"
  )
    throw Error("Invalid or duplicate adapter.");
  // The pending shell is never rendered or accepted from a file.
  return [
    ...entries,
    {
      layer: { ...meta, layerVersion: 2, asOf: "", features: [] },
      status: "waiting",
      local: false,
      enabled: false,
    },
  ];
}

export function refresh(
  entry: Entry,
  adapter: LiveAdapter,
  feeds: Readonly<Feeds> | null,
): Entry {
  if (!entry.enabled || !entry.status || entry.layer.id !== adapter.metadata.id)
    return entry;
  try {
    const next = feeds && adapter.read(feeds);
    if (!next) throw Error();
    const layer = parseLayer({
      ...adapter.metadata,
      layerVersion: 2,
      asOf: next.asOf,
      features: next.features,
    }) as FeatureLayer;
    if (
      shape(layer) !== adapter.geometry ||
      (entry.layer.asOf && layer.asOf < entry.layer.asOf)
    )
      throw Error();
    return { ...entry, layer, status: "current" };
  } catch {
    return { ...entry, status: entry.layer.asOf ? "delayed" : "unavailable" };
  }
}
