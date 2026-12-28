import {
  step,
  strong,
  sunHeight,
  type Farm,
  type Frame,
  type motion,
} from "./radar.ts";
import type { Feeds, Prices } from "./model.ts";

export const scenarios = [25, 50, 75] as const;
// Haurwitz horizontal clear-sky irradiance, scaled to 1 kW/m² and clipped
// to nameplate. Users choose an attenuation assumption independently of dBZ.
export function potential(site: Farm, at: number) {
  const sin = sunHeight(at, site.lon, site.lat);
  if (sin <= Math.sin(Math.PI / 36)) return 0;
  return site.solarMW * Math.min(1, 1.098 * sin * Math.exp(-0.059 / sin));
}

export function solarScenario(
  sites: Farm[],
  scan: Frame,
  track: ReturnType<typeof motion>,
  clock: number,
  percent: (typeof scenarios)[number],
) {
  if (
    !sites.length ||
    !scan.cells.some((v) => v > 0) ||
    !track ||
    clock < scan.at ||
    clock - scan.at > 3 * step ||
    !scenarios.includes(percent)
  )
    return null;
  const points = Array.from({ length: 7 }, (_, i) => ({
    at: scan.at + i * step,
    count: 0,
    clear: 0,
    loss: 0,
    delta: 0,
  }));
  for (const site of sites) {
    const mask = track.footprint[site.index];
    const present = scan.cells[site.index] >= strong;
    if (!present && !mask) continue;
    for (const [i, point] of points.entries()) {
      if (i ? !(mask & (1 << (i - 1))) : !present) continue;
      const clear = potential(site, point.at);
      if (clear > 0) {
        point.clear += clear;
        point.count++;
        point.loss += (clear * percent) / 100;
      }
    }
  }
  let energy = 0,
    up = 0,
    down = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i],
      prev = points[i - 1];
    p.delta = p.loss - prev.loss;
    energy += (p.loss + prev.loss) / 24; // five-minute trapezoid
    up = Math.max(up, p.delta);
    down = Math.max(down, -p.delta);
  }
  return {
    points,
    energy,
    up,
    down,
    peak: Math.max(...points.map((p) => p.loss)),
  };
}

export const priceMarkets = {
  texas: {
    route: "ercot",
    minutes: 15,
    reserve: "Physical responsive capability",
  },
  miso: { route: "miso", minutes: 5, reserve: "Estimated reserve margin" },
  spp: { route: "spp", minutes: 5, reserve: "Cleared operating reserves" },
};
export type PriceMarket = keyof typeof priceMarkets;
export const threshold = 100;

// A damped local trend benchmark for each location. All predictors are RT
// observations at or before issue time. Do not backfill history with DA or
// carry the latest price over gaps. Markets have different reporting cadences.
export function priceTrend(
  prices: Prices["rt"],
  market: PriceMarket,
  clock: number,
) {
  const period = priceMarkets[market].minutes * 60000;
  const asOf = new Map(
    prices.filter(
      ([t]) => Number.isFinite(t) && t <= clock && t >= clock - 4 * period,
    ),
  );
  const at = Math.max(...asOf.keys());
  if (!Number.isFinite(at) || clock - at > period + step) return null;
  const last = asOf.get(at),
    one = asOf.get(at - period),
    two = asOf.get(at - 2 * period);
  if (!last || !one || !two) return null;
  const locations = Object.keys(last)
    .flatMap((name) => {
      const a = two[name],
        b = one[name],
        rt = last[name];
      if (![a, b, rt].every(Number.isFinite)) return [];
      const trend = (rt - a) / 2;
      const steps = 30 / priceMarkets[market].minutes;
      const projection = Array.from({ length: steps }, (_, i) => ({
        at: at + period * (i + 1),
        value: rt + trend * (1 - 0.5 ** (i + 1)),
      })).filter((p) => p.at > clock);
      if (!projection.length) return [];
      const peak = Math.max(...projection.map((p) => p.value));
      return [
        {
          name,
          rt,
          peak,
          end: projection.at(-1)!.value,
          crossing:
            rt < threshold
              ? projection.find((p) => p.value >= threshold)?.at
              : undefined,
        },
      ];
    })
    .sort((a, b) => b.peak - a.peak);
  if (!locations.length) return null;
  return {
    at,
    locations,
    partial: locations.length !== Object.keys(last).length,
  };
}

export function priceWatch(
  feeds: Feeds | undefined,
  market: PriceMarket,
  clock: number,
) {
  const rt = feeds?.prices;
  const prices =
    !rt?.error && Array.isArray(rt?.series?.rt)
      ? priceTrend(rt.series.rt, market, clock)
      : null;
  const reserve = feeds?.reserves;
  const latest =
    !reserve?.error && Array.isArray(reserve?.series)
      ? reserve.series.findLast(
          ([at, mw]) =>
            at <= clock && at >= clock - 3 * step && Number.isFinite(mw),
        )
      : undefined;
  // Day-ahead prices are published ahead of delivery. Only use the
  // specific hour that contains the target interval, including hour ends.
  const hour = 3600000;
  const target = prices ? Math.ceil((prices.at + 1800000) / hour) * hour : null;
  const dayAhead =
    target && Array.isArray(rt?.series?.da)
      ? rt.series.da.find(([t]) => t === target)?.[1]
      : undefined;
  return { prices, reserve: latest, dayAhead };
}
