"""Synthetic sites for integration tests. No connections to utility accounts."""

import math


def example(_client, _port, *, midcontinent=False, southwest=False, region=None):
    sites = []
    locations = (
        [(-93.265, 44.978), (-90.199, 38.627), (-92.289, 34.746)]
        if midcontinent
        else [(-96.8, 32.8), (-95.38, 29.76), (-95.54, 29.83)]
    )
    if southwest:
        locations = [(-95.94, 41.26), (-97.52, 35.47), (-97.34, 37.69)]
    if region:
        from eia import ADAPTERS

        locations = list(ADAPTERS[region].PROFILE["cities"].values())[:3]
    for i, (lon, lat) in enumerate(locations):

        def channel(index, site=i):
            return {
                "kwh": [round((site + 1) * (2 + math.sin(t / 13 + index)), 3) for t in range(96)],
                "estimated": [8, 9] if index == 2 else [],
            }

        sites.append(
            {
                "site": {
                    "key": str(i),
                    "name": "Demo " + ["Campus", "Office", "Home"][i],
                    "origin": {"longitude": lon, "latitude": lat},
                    "footprints": [
                        {"height": 10, "ring": [[-14, -10], [14, -10], [14, 10], [-14, 10]]}
                    ],
                },
                "meter": {
                    "scope": ["Campus", "Office", "Home"][i],
                    "source": "Synthetic",
                    "geometryNote": "Synthetic test data only.",
                    "zoom": 18,
                    "days": [
                        {
                            "date": f"2026-01-0{d}",
                            "start": 1767247200000 + 86400000 * (d - 1),
                            "channels": [channel(j) for j in range(1 if i else 3)],
                        }
                        for d in [2, 1]
                    ],
                },
            }
        )
    return sites
