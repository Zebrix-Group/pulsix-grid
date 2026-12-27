import type {
  Map as MapView,
  GeoJSONSource,
  LayerSpecification,
} from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { featuresOf, shape, type Entry, type Layer } from "./sdk.ts";

export const layerId = (id: string) => "community-" + id;
type LayerMap = Pick<
  MapView,
  "addSource" | "addLayer" | "removeLayer" | "removeSource" | "getSource"
>;

function data(layer: Layer): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: featuresOf(layer).map(({ id, value, geometry }) => ({
      type: "Feature",
      geometry,
      properties: { ref: id, value },
    })),
  };
}

function style(id: string, layer: Layer, live: boolean): LayerSpecification {
  const color = layer.color;
  switch (shape(layer)) {
    case "Polygon":
      return {
        id,
        source: id,
        type: "fill",
        paint: {
          "fill-color": color,
          "fill-opacity": 0.32,
          "fill-outline-color": color,
        },
      };
    case "LineString":
      return {
        id,
        source: id,
        type: "line",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": color, "line-width": 4 },
      };
    default:
      return {
        id,
        source: id,
        type: "circle",
        paint: {
          "circle-color": color,
          "circle-radius":
            live && layer.id === "ercot-price-spread"
              ? [
                  "interpolate",
                  ["linear"],
                  ["abs", ["get", "value"]],
                  0,
                  6,
                  50,
                  14,
                ]
              : 7,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      };
  }
}

export function syncLayers(
  map: LayerMap,
  active: Map<string, Layer>,
  entries: Entry[],
) {
  const enabled = entries.filter((e) => e.enabled && e.layer.asOf);
  const next = new Set(enabled.map((e) => layerId(e.layer.id)));
  for (const id of active.keys()) {
    if (next.has(id)) continue;
    map.removeLayer(id);
    map.removeSource(id);
    active.delete(id);
  }
  const failed: string[] = [];
  for (const { layer, status } of enabled) {
    const id = layerId(layer.id);
    if (active.get(id) === layer) continue;
    let created = false;
    try {
      if (active.has(id)) {
        map.getSource<GeoJSONSource>(id)!.setData(data(layer));
      } else {
        map.addSource(id, { type: "geojson", data: data(layer) });
        created = true;
        // Keep station, line and plant hit targets above filled regions.
        map.addLayer(
          style(id, layer, !!status),
          shape(layer) === "Polygon" ? "lines" : undefined,
        );
      }
      active.set(id, layer);
    } catch {
      if (created) map.removeSource(id);
      failed.push(layer.id);
    }
  }
  return failed;
}
