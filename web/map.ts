import maplibregl, {
  type Map as MapView,
  type GeoJSONSource,
  type ExpressionSpecification,
} from "maplibre-gl";
import type { Feature, FeatureCollection, Position } from "geojson";
import { type Grid, type Twin } from "./model.ts";
import { profile, region, regional, isSpp } from "./region.ts";
export const visibility = {
  lines: true,
  stations: true,
  plants: true,
  counties: true,
  twins: true,
  prices: true,
};
export type Layers = typeof visibility;
/** Shaded relief and its frame. See relief.mjs. */
const reliefs: Record<string, [string, number, number, number, number]> = {
  alaska: ["relief-alaska", -180, 45, -100, 75],
  hawaii: ["relief-hawaii", -164, 16, -151, 25],
};
const [shading, west, south, east, north] = reliefs[region] ?? [
  "relief",
  -130,
  20,
  -63,
  55,
];
function points(
  data: Record<string, number[]>,
): Record<string, [number, number]> {
  return Object.fromEntries(
    Object.entries(data).map(([name, [lon, lat]]) => [
      name,
      [lon, lat] as [number, number],
    ]),
  );
}
export const cities = points(profile.cities);
export const anchors = points(profile.anchors);
const fc = (features: Feature[]): FeatureCollection => ({
  type: "FeatureCollection",
  features,
});
export function fit(map: MapView, duration = 500) {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const wide = w > 1050;
  map.fitBounds(profile.bounds as [[number, number], [number, number]], {
    padding: {
      top: 18,
      bottom: h < 500 ? 55 : 80,
      left: wide ? 226 : 12,
      right: wide ? 286 : 12,
    },
    duration,
    pitch: 0,
    bearing: 0,
  });
}
export function focus(
  map: MapView,
  coordinates: Position,
  zoom = 10,
  pitch = 0,
) {
  const w = map.getContainer().clientWidth;
  map.easeTo({
    center: [coordinates[0], coordinates[1]],
    zoom: w < 760 && pitch ? zoom - 0.65 : zoom,
    pitch,
    duration: 650,
    offset: w <= 760 ? [0, -102] : [-40, 0],
  });
}
export function locate(f: Feature): Position {
  const g = f.geometry;
  if (g.type === "LineString")
    return g.coordinates[Math.floor(g.coordinates.length / 2)];
  if (g.type === "Point") return g.coordinates;
  throw Error("No anchor");
}
/** Lets the 3D view answer clicks on shapes the map itself cannot see. */
export type Solid = {
  current: ((p: maplibregl.Point) => Feature | undefined) | null;
};
export function setup(
  container: HTMLElement,
  g: Grid,
  loaded: (m: MapView) => void,
  select: (layer: string, props: Record<string, any>) => void,
  activeLayers: ReadonlyMap<string, unknown>,
  solid?: Solid,
) {
  const map = new maplibregl.Map({
    container,
    style: {
      version: 8,
      sources: {},
      layers: [
        {
          id: "water",
          type: "background",
          paint: { "background-color": "#050e15" },
        },
      ],
    },
    attributionControl: false,
    center: isSpp ? [-101, 39] : regional ? [-94, 40] : [-99.6, 31.4],
    zoom: 5,
    minZoom: regional ? 1 : 3,
    maxZoom: 20,
    // Alaska sits against the edge of the map, so let the view cross it.
    renderWorldCopies: region === "alaska",
    canvasContextAttributes: { antialias: true },
  });
  fit(map, 0);
  map.once("load", () => {
    map.addSource("relief", {
      type: "image",
      url: import.meta.env.BASE_URL + `assets/${shading}.png`,
      coordinates: [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ],
    });
    const source = (key: string, data: Feature[]) =>
      map.addSource(key, {
        type: "geojson",
        data: fc(data),
        maxzoom: ["twins", "trees", "parcels"].includes(key) ? 18 : 13,
        tolerance: 0.25,
      });
    for (const k of [
      "land",
      "borders",
      "counties",
      "lines",
      "stations",
      "plants",
      "roads",
    ])
      source(k, g.layers[k]);
    source("twins", []);
    source("guides", []);
    source("parcels", []);
    source("trees", []);
    const stops = (...steps: (number | string)[]): ExpressionSpecification => [
      "interpolate",
      ["linear"],
      ["zoom"],
      ...steps,
    ];
    map.addLayer({
      id: "relief",
      type: "raster",
      source: "relief",
      paint: {
        "raster-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.95, 10, 0],
      },
    });
    map.addLayer({
      id: "land",
      type: "fill",
      source: "land",
      paint: { "fill-color": "#121d19", "fill-opacity": 0.24 },
    });
    map.addLayer({
      id: "region",
      type: "fill",
      source: "counties",
      paint: {
        "fill-color": "#081713",
        "fill-antialias": false,
        "fill-opacity": 0.59,
      },
    });
    map.addLayer({
      id: "counties",
      type: "line",
      source: "counties",
      paint: {
        "line-color": "#416355",
        "line-opacity": 0.55,
        "line-width": 0.65,
      },
    });
    map.addLayer({
      id: "borders",
      source: "borders",
      type: "line",
      paint: {
        "line-width": 1,
        "line-color": [
          "case",
          [
            "in",
            ["get", "state"],
            [
              "literal",
              "states" in profile
                ? Object.values(profile.states)
                : [profile.fips],
            ],
          ],
          "#b0d0ba",
          "#496156",
        ],
      },
    });
    map.addLayer({
      id: "roads",
      type: "line",
      source: "roads",
      minzoom: 7,
      paint: {
        "line-width": stops(7, 0.55, 12, 2, 17, 6),
        "line-color": "#4a6156",
        "line-opacity": stops(7, 0, 10, 0.6, 15, 0.62),
      },
    });
    const color: ExpressionSpecification = [
      "step",
      ["coalesce", ["get", "kv"], 0],
      "#6c8a81",
      69,
      "#4687ac",
      115,
      "#5ec0f7",
      200,
      "#48e2cc",
      345,
      "#22ff88",
    ];
    map.addLayer({
      id: "lines",
      type: "line",
      source: "lines",
      layout: { "line-join": "round" },
      paint: {
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4,
          ["case", [">=", ["coalesce", ["get", "kv"], 0], 345], 1.1, 0.48],
          8,
          ["case", [">=", ["coalesce", ["get", "kv"], 0], 345], 2.4, 1.25],
          15,
          4,
        ],
        "line-color": color,
        "line-opacity": [
          "case",
          [">=", ["coalesce", ["get", "kv"], 0], 345],
          0.95,
          0.73,
        ],
      },
    });
    for (const key of ["stations", "plants"]) {
      const plant = key === "plants";
      map.addLayer({
        id: key,
        source: key,
        type: "circle",
        paint: {
          "circle-radius": plant
            ? stops(4, 1.1, 6, 2.6, 11, 6)
            : stops(4, 0.35, 6, 1.15, 10, 3.8),
          "circle-color": plant ? "#f5a800" : "#d1e7f0",
          "circle-opacity": plant ? 0.94 : 0.81,
          "circle-stroke-width": stops(5, 0, 9, 1.2),
          "circle-stroke-color": "#050807",
        },
      });
    }
    map.addLayer({
      id: "guides",
      source: "guides",
      type: "line",
      minzoom: 15,
      paint: {
        "line-width": 1,
        "line-color": ["case", ["get", "major"], "#477860", "#2e5144"],
        "line-opacity": stops(15, 0, 17, 0.45, 20, 0.68),
      },
    });
    map.addLayer({
      id: "parcels",
      source: "parcels",
      type: "fill",
      paint: { "fill-color": "#23553f", "fill-opacity": 0.5 },
    });
    map.addLayer({
      id: "plots",
      source: "parcels",
      type: "line",
      paint: {
        "line-color": "#8db8a1",
        "line-dasharray": [4, 3],
        "line-width": 1.5,
      },
    });
    map.addLayer({
      id: "trees",
      source: "trees",
      type: "circle",
      minzoom: 14,
      paint: {
        "circle-radius": [
          "interpolate",
          ["exponential", 2],
          ["zoom"],
          14,
          ["*", 0.23, ["get", "radius"]],
          19,
          ["*", 7.5, ["get", "radius"]],
        ],
        "circle-pitch-alignment": "map",
        "circle-color": "#35895f",
        "circle-opacity": 0.62,
      },
    });
    map.addLayer({
      id: "twins",
      source: "twins",
      type: "fill-extrusion",
      paint: {
        "fill-extrusion-height": ["get", "height"],
        "fill-extrusion-color": "#22ff88",
        "fill-extrusion-opacity": 0.93,
      },
    });
    const picked = ["plants", "stations", "lines", "twins"];
    for (const k of picked) {
      map.addLayer({
        id: "selected-" + k,
        type: k === "lines" ? "line" : k === "twins" ? "line" : "circle",
        source: k,
        filter: ["==", ["get", "ref"], "__none__"],
        paint:
          k === "lines" || k === "twins"
            ? { "line-color": "#fff", "line-width": 3.5 }
            : {
                "circle-radius": 8,
                "circle-color": "#22ff88",
                "circle-stroke-width": 2,
                "circle-stroke-color": "#fff",
              },
      } as maplibregl.LayerSpecification);
    }
    function hits(p: maplibregl.Point, r: number) {
      return map.queryRenderedFeatures(
        [
          [p.x - r, p.y - r],
          [p.x + r, p.y + r],
        ],
        {
          layers: activeLayers.size
            ? [...picked, ...activeLayers.keys()]
            : picked,
        },
      )[0];
    }
    map.on("click", (e) => {
      const column = solid?.current?.(e.point);
      if (column) return select("plants", column.properties ?? {});
      const hit = hits(e.point, 1) ?? hits(e.point, 5);
      select(hit?.source ?? "", hit?.properties ?? {});
    });
    map.on("mousemove", (e) => {
      map.getCanvas().style.cursor =
        solid?.current?.(e.point) || hits(e.point, 3) ? "pointer" : "";
    });
    loaded(map);
  });
  return map;
}
export function drawTwins(map: MapView, twins: Twin[]) {
  // Local metric drafting guides only. Never infer parcel boundaries.
  const guides = twins
    .filter((t) => t.key.startsWith("meter:"))
    .flatMap((t) => {
      const [x, y] = t.origin;
      const dy = 180 / (Math.PI * 6371008.8),
        dx = dy / Math.cos((y * Math.PI) / 180);
      const grid: Feature[] = [];
      for (let i = -50; i <= 50; i++) {
        const k = i * 10;
        grid.push({
          type: "Feature",
          properties: { major: i % 5 === 0 },
          geometry: {
            type: "MultiLineString",
            coordinates: [
              [
                [x + dx * k, y - 500 * dy],
                [x + dx * k, y + 500 * dy],
              ],
              [
                [x - dx * 500, y + k * dy],
                [x + dx * 500, y + k * dy],
              ],
            ],
          },
        });
      }
      return grid;
    });
  (map.getSource("guides") as GeoJSONSource).setData(fc(guides));
  const features = twins.flatMap((t) =>
    t.geometry.coordinates.map((coordinates, i): Feature => ({
      type: "Feature",
      properties: { ref: t.key, name: t.name, height: t.heights[i] },
      geometry: { type: "Polygon", coordinates },
    })),
  );
  (map.getSource("trees") as GeoJSONSource).setData(
    fc(
      twins.flatMap((t) =>
        t.trees.map(([x, y, radius]): Feature => ({
          type: "Feature",
          properties: { radius },
          geometry: { type: "Point", coordinates: [x, y] },
        })),
      ),
    ),
  );
  (map.getSource("parcels") as GeoJSONSource).setData(
    fc(
      twins.flatMap((t) =>
        t.parcels.map((ring) => ({
          type: "Feature" as const,
          properties: {},
          geometry: { type: "Polygon" as const, coordinates: [ring] },
        })),
      ),
    ),
  );
  (map.getSource("twins") as GeoJSONSource).setData(fc(features));
}
export function change(
  map: MapView,
  v: Layers,
  kv: number,
  tech: string,
  layer?: string,
  ref?: string,
) {
  for (const k of ["parcels", "plots", "trees", "guides"])
    map.setLayoutProperty(k, "visibility", v.twins ? "visible" : "none");
  for (const k of [
    "counties",
    "lines",
    "stations",
    "plants",
    "twins",
  ] as const) {
    map.setLayoutProperty(k, "visibility", v[k] ? "visible" : "none");
    if (k === "counties") continue;
    map.setLayoutProperty(
      "selected-" + k,
      "visibility",
      v[k] ? "visible" : "none",
    );
    map.setFilter("selected-" + k, [
      "==",
      ["get", "ref"],
      layer === k ? (ref ?? "") : "__none__",
    ]);
  }
  map.setFilter("plants", tech ? ["in", tech, ["get", "tech"]] : null);
  map.setFilter(
    "lines",
    kv ? [">=", ["coalesce", ["get", "kv"], 0], kv] : null,
  );
}
