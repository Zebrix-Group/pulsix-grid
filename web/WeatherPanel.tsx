import { useEffect, useMemo, useState } from "react";
import type { Layer, LayerFeature } from "./layers/sdk.ts";
import {
  metrics,
  observations,
  stormLayer,
  timeLabel,
  weatherEntries,
  type Metric,
  type Observations,
  type Storms,
  type WeatherFeature,
  type WeatherLayer,
} from "./weather.ts";

import { gridHref, weatherPath, region, unreported } from "./region.ts";
const intervals = { stations: 300000, solar: 1800000, storms: 120000 };
type Resource = keyof typeof intervals;
function useFeed<T extends Observations | Storms>(
  base: string,
  kind: Resource | null,
) {
  const [result, setResult] = useState<{ kind: Resource; data: T | null }>();
  useEffect(() => {
    if (!kind) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    let timer: number;
    const source = kind;
    async function poll() {
      let data: T | null = null;
      try {
        const r = await fetch(base + weatherPath + source, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(20000),
          ]),
        });
        if (!r.ok) throw Error();
        const value = await r.json();
        if (
          Number.isFinite(value.checked) &&
          Array.isArray(source === "storms" ? value.alerts : value.stations)
        )
          data = value;
      } catch {
        /* Report unavailable and keep only dated station data. */
      }
      if (controller.signal.aborted) return;
      setResult((old) => {
        if (!data && source !== "storms" && old?.kind === source && old.data)
          return { kind: source, data: { ...old.data, error: true } };
        return { kind: source, data };
      });
      timer = window.setTimeout(
        poll,
        data && !data.error ? intervals[source] : 120000,
      );
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [base, kind]);
  return result?.kind === kind ? result?.data : undefined;
}

export function useWeather(base: string, replay: number | null, clock: number) {
  const [metric, setMetric] = useState<Metric | null>(null);
  const [alerts, setAlerts] = useState(false);
  const data = useFeed<Observations>(
    base,
    metric ? (metric === "solar" ? "solar" : "stations") : null,
  );
  const feed = useFeed<Storms>(
    base,
    alerts && replay === null ? "storms" : null,
  );
  const [tick, setTick] = useState(Date.now);
  useEffect(() => {
    if (!alerts && !metric) return;
    setTick(Date.now());
    const id = window.setInterval(() => setTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [alerts, metric, feed, data]);
  const now = Math.max(clock, tick);
  const surface = useMemo(
    () => (metric && data ? observations(metric, data, now, replay) : null),
    [metric, data, now, replay],
  );
  const storm = useMemo(
    () => (alerts && feed && replay === null ? stormLayer(feed, now) : null),
    [alerts, feed, now, replay],
  );
  const entries = useMemo(
    () => weatherEntries(surface, storm?.layer ?? null),
    [surface, storm],
  );
  return {
    metric,
    setMetric,
    alerts,
    setAlerts,
    data,
    feed,
    surface,
    storm,
    entries,
    replay,
  };
}
type Weather = ReturnType<typeof useWeather>;
type Inspect = (layer: Layer, feature: LayerFeature) => void;

function Picker({ layer, inspect }: { layer: WeatherLayer; inspect: Inspect }) {
  return (
    <select
      value=""
      aria-label={"Inspect " + layer.title}
      onChange={(e) => {
        const f = layer.features.find((f) => f.id === e.target.value);
        if (f) inspect(layer, f);
      }}
    >
      <option disabled value="">
        Inspect {layer.id === "weather:storms" ? "an alert" : "a station"}…
      </option>
      {layer.features.map((f) => (
        <option key={f.id} value={f.id}>
          {f.label} · {f.alert ? f.alert.area : f.value + " " + layer.unit}
        </option>
      ))}
    </select>
  );
}

export function WeatherPanel({
  weather: w,
  inspect,
}: {
  weather: Weather;
  inspect: Inspect;
}) {
  const { metric, surface, storm } = w;
  const active = Number(!!metric) + Number(w.alerts);
  const m = metric && metrics[metric];
  const delayed = surface?.features.filter((f) => f.delayed).length ?? 0;
  return (
    <details className="community weather">
      <summary>
        Weather <span>{active ? active + " on" : "NOAA"}</span>
      </summary>
      {region === "national" ? (
        <small>
          Latest observations and alerts stay independent of playback. METAR
          stations are sampled by 1° cell.
        </small>
      ) : (
        <a
          className="twinlink"
          href={gridHref({
            region: "national",
            radar: "1",
            ...(!unreported && { isos: region }),
          })}
        >
          Radar & solar exposure ↗
        </a>
      )}
      <div className="weather-options">
        {(Object.keys(metrics) as Metric[]).map((k) => (
          <button
            key={k}
            aria-pressed={metric === k}
            onClick={() => w.setMetric(metric === k ? null : k)}
          >
            {metrics[k].name}
            <small>{metrics[k].unit}</small>
          </button>
        ))}
      </div>
      {m && (
        <div className="weather-readout" role="status">
          <div
            className="weather-scale"
            style={{
              background: "linear-gradient(90deg," + m.colors.join(",") + ")",
            }}
          />
          <div className="weather-values">
            {m.limits.map((n) => (
              <span key={n}>{n}</span>
            ))}
          </div>
          <small>{m.source}</small>
          {surface && w.data ? (
            <>
              <p>
                {surface.features.length} of {w.data.expected} stations
                {delayed > 0 && " · " + delayed + " delayed"}
              </p>
              {surface.features.length > 0 ? (
                <>
                  <small>
                    Latest reading · {timeLabel(Date.parse(surface.asOf))}
                  </small>
                  <Picker layer={surface} inspect={inspect} />
                </>
              ) : (
                <small>No readings in this time window.</small>
              )}
              {w.data.error && (
                <small>Update failed. Showing cached readings.</small>
              )}
            </>
          ) : (
            <small>
              {w.data === undefined
                ? "Loading observations…"
                : "Observations unavailable."}
            </small>
          )}
          <small>
            {w.replay !== null
              ? "Replay · latest reading at or before the selected interval."
              : "Measured at individual stations."}{" "}
            {metric === "solar" &&
              "Five-minute averages can arrive hours late."}
          </small>
        </div>
      )}
      <label className="storm-toggle">
        <input
          type="checkbox"
          checked={w.alerts}
          onChange={(e) => w.setAlerts(e.target.checked)}
        />
        Storm alerts
      </label>
      {w.alerts && (
        <div className="weather-readout" role="status">
          {w.replay !== null ? (
            <small>Alerts are live only. Return to Live to view them.</small>
          ) : storm && w.feed ? (
            <>
              <strong>
                {storm.events.length} active storm{" "}
                {storm.events.length === 1 ? "alert" : "alerts"}
              </strong>
              <small>NWS · checked {timeLabel(w.feed.checked)}</small>
              {storm.layer.features.length > 0 && (
                <Picker layer={storm.layer} inspect={inspect} />
              )}
              {!!storm.unmapped.length && (
                <details>
                  <summary>
                    {storm.unmapped.length} without map polygons
                  </summary>
                  {storm.unmapped.map((a) => (
                    <small key={a.id}>
                      {a.event} · {a.area} · No map polygon · Ends by{" "}
                      {timeLabel(a.expires)}
                    </small>
                  ))}
                </details>
              )}
            </>
          ) : (
            <small>
              {w.feed === undefined
                ? "Checking NWS…"
                : "NWS alerts unavailable. Coverage unknown."}
            </small>
          )}
          <small>
            Alert areas only. For safety decisions, check{" "}
            <a href="https://www.weather.gov/" target="_blank" rel="noreferrer">
              official NWS warnings
            </a>
            .
          </small>
        </div>
      )}
    </details>
  );
}

export function WeatherDetails({
  layer,
  feature: f,
}: {
  layer: Layer;
  feature: WeatherFeature;
}) {
  const a = f.alert;
  return (
    <div className="layer-details">
      <h3>{f.label}</h3>
      {a ? (
        <>
          <p>
            {a.severity} · {a.area}
          </p>
          <strong>Storm alert</strong>
          <p>
            Issued {timeLabel(a.sent)}
            <br />
            Ends by {timeLabel(a.expires)}
          </p>
          <a href="https://www.weather.gov/" target="_blank" rel="noreferrer">
            Official NWS warnings
          </a>
        </>
      ) : (
        <>
          <p>{layer.title} · Measured</p>
          <strong>
            {f.value} {layer.unit}
          </strong>
          <p>
            {f.delayed ? "Delayed · " : ""}
            {timeLabel(f.at)}
          </p>
          {layer.id === "weather:solar" && (
            <small>
              Five-minute mean global solar irradiance ending at this time.
            </small>
          )}
        </>
      )}
      <small>{layer.source}</small>
    </div>
  );
}
