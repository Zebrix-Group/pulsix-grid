import {
  parseLayer,
  type Entry,
  type FeatureLayer,
  type LayerFeature,
  type Position,
} from "./layers/sdk.ts";

export const metrics = {
  temperature: {
    name: "Temperature",
    unit: "°F",
    source: "NOAA Aviation Weather Center · METAR",
    limits: [15, 45, 67, 85, 105],
    colors: ["#789cff", "#60dcff", "#60edb0", "#ffc557", "#ff5665"],
  },
  wind: {
    name: "Wind speed",
    unit: "mph",
    source: "NOAA Aviation Weather Center · METAR",
    limits: [0, 8, 16, 30, 50],
    colors: ["#bfe7ff", "#51e5db", "#4f90ff", "#c889ff", "#ff6290"],
  },
  solar: {
    name: "Solar irradiance",
    unit: "W/m²",
    source: "NOAA NCEI · USCRN",
    limits: [0, 150, 400, 700, 1000],
    colors: ["#8997c3", "#f5d984", "#ffb139", "#ff742d", "#ff394b"],
  },
};
export type Metric = keyof typeof metrics;
export type Station = {
  id: string;
  name: string;
  coordinates: Position;
  rows: (number | null)[][];
};
export type Observations = {
  checked: number;
  stations: Station[];
  expected: number;
  error: boolean;
};
export type Alert = {
  id: string;
  event: string;
  area: string;
  sent: number;
  expires: number;
  severity: string;
  polygons: Position[][][];
};
export type Storms = {
  checked: number;
  updated: number;
  alerts: Alert[];
  error: boolean;
};
export type WeatherFeature = LayerFeature & {
  at: number;
  alert?: Alert;
  delayed?: boolean;
};
export type WeatherLayer = Omit<FeatureLayer, "features"> & {
  features: WeatherFeature[];
};
import { profile, region } from "./region.ts";
const minute = 60000;
export const timeLabel = (ms: number) =>
  new Date(ms)
    .toLocaleString("en-US", {
      timeZone: region === "national" ? "UTC" : profile.timezone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    })
    .replace("GMT-5", "EST");

function weatherLayer(
  id: string,
  title: string,
  source: string,
  unit: string,
  color: string,
  features: WeatherFeature[],
  time: number,
  freshForMinutes: number,
): WeatherLayer {
  return {
    layerVersion: 2,
    id: "weather:" + id,
    title,
    source,
    unit,
    color,
    features,
    license: "NOAA",
    observation: id === "storms" ? "inferred" : "measured",
    asOf: new Date(time).toISOString().replace(/\.\d{3}Z$/, "Z"),
    freshForMinutes,
  };
}

export function observations(
  metric: Metric,
  data: Observations,
  now: number,
  replay: number | null,
) {
  const at = replay ?? now;
  const solar = metric === "solar";
  const column = metric === "wind" ? 2 : 1;
  const fresh = solar ? (replay === null ? 180 : 10) : 90;
  const limit = replay !== null ? (solar ? 15 : 90) : solar ? 360 : 180;
  const features: WeatherFeature[] = [];
  let latest = 0;
  for (const site of data.stations) {
    const row = site.rows.findLast(
      (r) => r[0] !== null && r[0] <= at && Number.isFinite(r[column]),
    );
    if (!row || row[0] === null || at - row[0] > limit * minute) continue;
    latest = Math.max(latest, row[0]);
    features.push({
      id: site.id,
      label: site.name,
      value: row[column]!,
      at: row[0],
      delayed: data.error || at - row[0] > fresh * minute,
      geometry: { type: "Point", coordinates: site.coordinates },
    });
  }
  const m = metrics[metric];
  return weatherLayer(
    metric,
    m.name,
    m.source,
    m.unit,
    m.colors[2],
    features,
    latest,
    fresh,
  );
}

export function stormLayer(data: Storms, now: number) {
  if (
    data.error ||
    !Array.isArray(data.alerts) ||
    !Number.isFinite(data.checked) ||
    now - data.checked > 5 * minute ||
    data.checked > now + minute
  )
    return null;
  const events = data.alerts.filter((a) => a.expires > now && a.sent <= now);
  const layer = weatherLayer(
    "storms",
    "Storm alerts",
    "NOAA · National Weather Service",
    "alert",
    "#ff476b",
    [],
    data.checked,
    5,
  );
  const unmapped: Alert[] = [];
  for (const event of events) {
    let mapped = false;
    for (const [index, coordinates] of event.polygons.entries()) {
      const feature: WeatherFeature = {
        id: event.id + "-" + index,
        label: event.event,
        value: 1,
        at: event.sent,
        alert: event,
        geometry: { type: "Polygon", coordinates },
      };
      const { at, alert, ...plain } = feature;
      try {
        parseLayer({ ...layer, id: "nws", features: [plain] });
        layer.features.push(feature);
        mapped = true;
      } catch {
        continue;
      }
    }
    if (!mapped) unmapped.push(event);
  }
  return { events, layer, unmapped };
}

export function weatherEntries(
  surface: WeatherLayer | null,
  storms: WeatherLayer | null,
): Entry[] {
  return [surface, storms].flatMap((layer) =>
    layer?.features.length
      ? [{ layer, enabled: true, local: false, status: "current" as const }]
      : [],
  );
}
