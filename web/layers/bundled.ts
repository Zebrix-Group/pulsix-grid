import type { PointLayer } from "./sdk.ts";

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

export const bundledLayers: PointLayer[] = [example];
