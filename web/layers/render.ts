import type { Map as MapView } from "maplibre-gl";
import type { Entry } from "./sdk.ts";

export const layerId = (id: string) => "community-" + id;
type LayerMap = Pick<
  MapView,
  "addSource" | "addLayer" | "removeLayer" | "removeSource"
>;

// Only the host controls MapLibre. Each entry owns one source and one circle layer.
export function syncLayers(
  map: LayerMap,
  active: Set<string>,
  entries: Entry[],
) {
  const enabled = entries.filter((e) => e.enabled);
  const next = new Set(enabled.map((e) => layerId(e.layer.id)));
  for (const id of active) {
    if (next.has(id)) continue;
    map.removeLayer(id);
    map.removeSource(id);
    active.delete(id);
  }
  const failed: string[] = [];
  for (const { layer } of enabled) {
    const id = layerId(layer.id);
    if (active.has(id)) continue;
    let created = false;
    try {
      map.addSource(id, {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: layer.points.map((p) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: p.coordinates },
            properties: { ref: p.id },
          })),
        },
      });
      created = true;
      map.addLayer({
        id,
        source: id,
        type: "circle",
        paint: {
          "circle-color": layer.color,
          "circle-radius": 7,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      });
      active.add(id);
    } catch {
      if (created) map.removeSource(id);
      failed.push(layer.id);
    }
  }
  return failed;
}
