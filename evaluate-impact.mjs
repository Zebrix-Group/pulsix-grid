/** Score saved public observations offline. See IMPACT.md for file formats. */
import { readFileSync } from "node:fs";
import { farms, outlook, strong, step } from "./web/radar.ts";
import { decode } from "./web/radarScan.ts";
import { priceMarkets, priceTrend, threshold } from "./web/impact.ts";

const [kind, ...args] = process.argv.slice(2);
async function compareRadar(instant, sites) {
  const at = Date.parse(instant);
  if (!instant.endsWith("Z") || !Number.isFinite(at) || at % step)
    throw Error("Use a five-minute UTC timestamp");
  const frame = async (minutes) => {
    const t = at + minutes * 60000;
    const bytes = readFileSync(".cache/" + t / 1000 + ".mrms");
    const { cells } = await decode(new Uint8Array(bytes).buffer);
    if (!cells.some((x) => x > 0)) throw Error("Empty mosaic");
    return { at: t, cells };
  };
  const current = await frame(0);
  const track = outlook([await frame(-10), current], at);
  if (!track) throw Error("Missing motion inputs");
  for (const horizon of [15, 30]) {
    const observed = (await frame(horizon)).cells;
    const result = {
      instant,
      horizon,
      actual: 0,
      predicted: 0,
      hits: 0,
      persistence: 0,
      persistenceHits: 0,
    };
    for (const { index } of sites) {
      const predicted = !!(track.footprint[index] & (1 << (horizon / 5 - 1)));
      const actual = observed[index] >= strong;
      const flat = current.cells[index] >= strong;
      result.actual += Number(actual);
      result.predicted += Number(predicted);
      result.hits += Number(actual && predicted);
      result.persistence += Number(flat);
      result.persistenceHits += Number(actual && flat);
    }
    console.log(JSON.stringify(result));
  }
}
function comparePrices(market, file) {
  if (!Object.hasOwn(priceMarkets, market))
    throw Error("Unsupported price market");
  const rows = JSON.parse(readFileSync(file, "utf8"));
  const data = new Map(rows),
    period = priceMarkets[market].minutes * 60000;
  const result = { market, n: 0, crossings: 0, hits: 0, falseAlarms: 0 };
  let trend = 0,
    flat = 0;
  for (const [t] of data) {
    const past = [];
    for (let j = -2; j <= 0; j++) {
      const k = t + j * period;
      if (data.has(k)) past.push([k, data.get(k)]);
    }
    const forecast = priceTrend(past, market, t);
    if (!forecast) continue;
    for (const { name, rt, end, crossing } of forecast.locations) {
      const future = Array.from(
        { length: 1800000 / period },
        (_, i) => data.get(t + (i + 1) * period)?.[name],
      );
      if (!future.every(Number.isFinite)) continue;
      const target = future.at(-1);
      result.n++;
      trend += Math.abs(end - target);
      flat += Math.abs(rt - target);
      if (rt >= threshold) continue;
      const actual = future.some((p) => p >= threshold);
      result.crossings += Number(actual);
      result.hits += Number(actual && !!crossing);
      result.falseAlarms += Number(!actual && !!crossing);
    }
  }
  console.log(
    JSON.stringify({
      ...result,
      trendMAE: result.n ? trend / result.n : null,
      flatMAE: result.n ? flat / result.n : null,
    }),
  );
}
if (kind === "radar" && args.length) {
  const sites = farms(
    JSON.parse(gunzipSync(readFileSync(".cache/national.json.gz"))),
  );
  if (!sites.length) throw Error("Refresh national solar inventory");
  for (const instant of args) compareRadar(instant, sites);
} else if (kind === "prices" && args.length === 2) comparePrices(...args);
else throw Error("Expected radar <UTC>... or prices <market> <file>");
