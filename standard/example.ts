export function exampleTwin() {
  const baseline = Array.from({ length: 24 }, (_, hour) =>
    hour >= 8 && hour < 18 ? 45 : 12,
  );
  return {
    twinVersion: 1,
    site: {
      key: "synthetic-office",
      name: "Fictional Texas Office",
      origin: { longitude: -97.74, latitude: 30.27 },
      footprints: [
        {
          ring: [
            [0, 0],
            [36, 0],
            [36, 24],
            [0, 24],
          ],
          height: 9,
        },
      ],
      parcels: [
        [
          [-10, -10],
          [46, -10],
          [46, 34],
          [-10, 34],
        ],
      ],
      trees: [
        [-6, 4, 3],
        [-6, 15, 2],
      ],
    },
    replay: {
      lanes: {
        baseline: { kw: baseline },
        shifted: {
          kw: baseline.map((v, h) => v + (h === 15 ? -8 : h === 19 ? 8 : 0)),
        },
      },
    },
  };
}
