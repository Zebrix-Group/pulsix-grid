import { parseTwin, type Twin } from "./model.ts";
type Channel = { kwh: number[]; estimated: number[] };
type Day = { date: string; start: number; channels: Channel[] };
type Meter = {
  source: string;
  scope: string;
  geometryNote: string;
  zoom: number;
  days: Day[];
};
export type MeterTwin = Twin & { meter: Meter };

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function localDate(ms: number) {
  const parts = dayFormat.formatToParts(ms);
  return ["year", "month", "day"]
    .map((k) => parts.find((x) => x.type === k)!.value)
    .join("-");
}
export function delayed(date: string, now = Date.now()) {
  return date < localDate(now - 86400000);
}
export function intervalTime(day: Day, i: number) {
  return new Date(day.start + 900000 * i).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "America/Chicago",
    timeZoneName: "short",
  });
}
function check(ok: unknown) {
  if (!ok) throw Error("Invalid meter projection");
}
export function parsePortfolio(data: unknown): MeterTwin[] {
  const { version, sites } = data as {
    version: number;
    sites: { meter: Meter }[];
  };
  check(version === 1 && Array.isArray(sites) && sites.length <= 100);
  const keys = new Set<string>();
  return sites.map((doc) => {
    const t = parseTwin(doc),
      m = doc.meter;
    check(!keys.has(t.key) && !Object.keys(t.lanes).length);
    keys.add(t.key);
    check(
      [m.source, m.scope, m.geometryNote].every(
        (x) => typeof x === "string" && x.length && x.length <= 250,
      ),
    );
    check(
      Number.isFinite(m.zoom) &&
        m.zoom >= 13 &&
        m.zoom <= 20 &&
        m.days.length &&
        m.days.length <= 31,
    );
    m.days.forEach((d, i) => {
      check(
        Number.isSafeInteger(d.start) &&
          localDate(d.start) === d.date &&
          localDate(d.start - 1) !== d.date &&
          (!i || d.date < m.days[i - 1].date),
      );
      const n = d.channels[0].kwh.length;
      check(
        [92, 96, 100].includes(n) &&
          localDate(d.start + n * 900000 - 1) === d.date &&
          localDate(d.start + n * 900000) !== d.date,
      );
      check(
        d.channels.length <= 32 &&
          d.channels.length === m.days[0].channels.length,
      );
      d.channels.forEach((c) =>
        check(
          c.kwh.length === n &&
            c.kwh.every((v) => Number.isFinite(v) && v >= 0) &&
            c.estimated.every((x) => Number.isInteger(x) && x >= 0 && x < n) &&
            new Set(c.estimated).size === c.estimated.length,
        ),
      );
    });
    return { ...t, key: "meter:" + t.key, meter: m };
  });
}
export function usage(day: Day, channel = -1) {
  const group = channel < 0 ? day.channels : [day.channels[channel]];
  const estimated = new Set(group.flatMap((c) => c.estimated));
  const kw = group[0].kwh.map((_, i) =>
    group.reduce((sum, c) => sum + 4 * c.kwh[i], 0),
  );
  const peak = Math.max(...kw);
  return {
    kw,
    peak,
    peakIndex: kw.indexOf(peak),
    kwh: kw.reduce((x, y) => x + y, 0) / 4,
    estimated,
  };
}

// Preserve elapsed order: on a fall-back day two starts share the same clock time.
export function intervalRows(day: Day, result: ReturnType<typeof usage>) {
  return result.kw.map((kw, i) => ({
    start: intervalTime(day, i),
    kw,
    kwh: kw / 4, // Mean power over a quarter hour.
    quality: result.estimated.has(i) ? "Estimated" : "Actual",
  }));
}
