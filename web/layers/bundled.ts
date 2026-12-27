import type { PointLayer, FeatureLayer, Layer } from "./sdk.ts";

// Add reviewed point snapshots here. No requests, credentials or raw datasets.
export const example = {
  layerVersion: 1,
  id: "example-wind",
  title: "Wind speed demo",
  color: "#de99ff",
  unit: "m/s",
  source: "Pulsix Grid · fictional weather stations",
  license: "MIT",
  observation: "simulated",
  asOf: "2026-01-15T18:00:00Z",
  freshForMinutes: 60,
  points: [
    {
      id: "plains",
      label: "High Plains",
      coordinates: [-101.55, 34.7],
      value: 9.2,
    },
    {
      id: "west",
      label: "West Texas",
      coordinates: [-103.28, 31.54],
      value: 6.8,
    },
    {
      id: "central",
      label: "Hill Country",
      coordinates: [-99.13, 30.85],
      value: 4.3,
    },
    {
      id: "coast",
      label: "Gulf Coast",
      coordinates: [-97.58, 27.25],
      value: 7.1,
    },
  ],
} satisfies PointLayer;

const demo = {
  layerVersion: 2,
  source: "Pulsix Grid · fictional planning example",
  license: "MIT",
  observation: "simulated",
  asOf: "2026-01-15T18:00:00Z",
  freshForMinutes: 60,
} as const;

export const lineExample = {
  ...demo,
  id: "demo-routes",
  title: "Route demo",
  color: "#70deff",
  unit: "MW",
  features: [
    {
      id: "alpha",
      label: "Fictional corridor",
      value: 120,
      geometry: {
        type: "LineString",
        coordinates: [
          [-103.4, 32.8],
          [-102.1, 33.4],
          [-101, 33.1],
          [-100.3, 32.25],
        ],
      },
    },
  ],
} satisfies FeatureLayer;

export const polygonExample = {
  ...demo,
  id: "demo-areas",
  title: "Study area demo",
  color: "#ffca62",
  unit: "MWh",
  features: [
    {
      id: "south",
      label: "Fictional study area",
      value: 36,
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-100.9, 29.75],
            [-99.4, 29.75],
            [-99.1, 30.7],
            [-100, 31.25],
            [-100.9, 30.55],
            [-100.9, 29.75],
          ],
        ],
      },
    },
  ],
} satisfies FeatureLayer;

export const bundledLayers: Layer[] = [example, lineExample, polygonExample];
