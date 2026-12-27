import type { Feature } from "geojson";
import type { FeatureLayer, LayerFeature, Position } from "./layers/sdk.ts";

export type Reading = number | null;
export type Hour = {
  end: number;
  demand: Reading;
  wind: Reading;
  solar: Reading;
};
export type Site = {
  name: string;
  coordinates: Position;
  updated: number;
  temperature: Reading[];
  windSpeed: Reading[];
  windGust: Reading[];
  skyCover: Reading[];
  probabilityOfThunder: Reading[];
};
export type Outlook = {
  checked: number;
  error: boolean;
  hours: Hour[];
  sites: Site[];
  expected: number;
  demandUpdated: Reading;
  renewablesUpdated: Reading;
};
export const hour = 3600000;
export const levels = ["Unrated", "Lower", "Elevated", "High"];
export const colors = ["#8997a0", "#22cf99", "#ffba50", "#ff586a"];
const mph = (v: Reading) => (Number.isFinite(v) ? v! / 1.609344 : null);

// Experimental weather exposure screen. Missing inputs cannot justify a lower tier.
export function risk(gust: Reading, thunder: Reading) {
  if (
    gust == null ||
    thunder == null ||
    !Number.isFinite(gust) ||
    !Number.isFinite(thunder)
  )
    return 0;
  if (gust >= 58 || (gust >= 40 && thunder >= 50)) return 3;
  if (gust >= 40 || thunder >= 30) return 2;
  return 1;
}
export function net(h: Hour) {
  return h.demand == null || h.wind == null || h.solar == null
    ? null
    : h.demand - h.wind - h.solar;
}
// Compare consecutive hour ends only. Never bridge a missing forecast.
export function largestRamp(hours: Hour[]) {
  let best: { end: number; mw: number } | undefined;
  for (let i = 1; i < hours.length; i++) {
    const prev = net(hours[i - 1]),
      next = net(hours[i]);
    if (
      prev == null ||
      next == null ||
      hours[i].end - hours[i - 1].end !== hour
    )
      continue;
    const mw = next - prev;
    if (mw > (best?.mw ?? 0)) best = { end: hours[i].end, mw };
  }
  return best;
}
export function future(data: Outlook, now: number) {
  if (
    data.error ||
    !Number.isFinite(data.checked) ||
    data.checked > now + 60000 ||
    now - data.checked > 30 * 60000
  )
    return [];
  const fresh = (stamp: Reading, limit: number) =>
    stamp != null && stamp <= now + 60000 && now - stamp <= limit * hour;
  const load = fresh(data.demandUpdated, 1),
    renewable = fresh(data.renewablesUpdated, 3);
  return data.hours
    .filter((h) => h.end > now && h.end <= now + 24 * hour)
    .map((h) => ({
      end: h.end,
      demand: load ? h.demand : null,
      wind: renewable ? h.wind : null,
      solar: renewable ? h.solar : null,
    }));
}

export type ForecastFeature = LayerFeature & {
  end: number;
  issued: number;
  gust: Reading;
  thunder: Reading;
  temp: Reading;
  wind: Reading;
  cloud: Reading;
  substations: number | null;
};
export type ForecastLayer = Omit<FeatureLayer, "features"> & {
  features: ForecastFeature[];
};

export function exposure(sites: Site[], stations?: Feature[]) {
  return sites.map(({ coordinates: [lon, lat] }) => {
    if (!stations) return null;
    const scale = Math.cos((lat * Math.PI) / 180);
    return stations.filter(({ geometry: g }) => {
      if (g.type !== "Point") return false;
      const [x, y] = g.coordinates;
      return Math.hypot((x - lon) * scale, y - lat) * 69.1 <= 10;
    }).length;
  });
}

export function forecastLayer(
  d: Outlook,
  end: number,
  counts: (number | null)[],
  now: number,
): ForecastLayer {
  const i = d.hours.findIndex((h) => h.end === end);
  const features: ForecastFeature[] = [];
  d.sites.forEach((s, index) => {
    if (
      i < 0 ||
      !Number.isFinite(s.updated) ||
      now - s.updated > 18 * hour ||
      s.updated > now + 60000
    )
      return;
    const gust = mph(s.windGust[i]),
      thunder = s.probabilityOfThunder[i] ?? null;
    const c = s.temperature[i];
    features.push({
      id: s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      label: s.name,
      geometry: { type: "Point", coordinates: s.coordinates },
      value: risk(gust, thunder),
      end,
      issued: s.updated,
      gust,
      thunder,
      temp: c == null ? null : c * 1.8 + 32,
      wind: mph(s.windSpeed[i]),
      cloud: s.skyCover[i] ?? null,
      substations: counts[index] ?? null,
    });
  });
  return {
    id: "forecast:storms",
    layerVersion: 2,
    title: "Storm outage risk",
    source: "NWS grid forecasts",
    license: "NOAA",
    unit: "tier",
    color: colors[0],
    observation: "inferred",
    asOf: new Date(d.checked).toISOString(),
    freshForMinutes: 30,
    features,
  };
}
