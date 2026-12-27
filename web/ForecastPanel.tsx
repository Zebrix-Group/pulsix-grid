import { useEffect, useMemo, useState } from "react";
import type { Feature } from "geojson";
import type { Entry, Layer, LayerFeature } from "./layers/sdk.ts";
import {
  colors,
  exposure,
  forecastLayer,
  future,
  levels,
  largestRamp,
  net,
  type ForecastFeature,
  type Hour,
  type Outlook,
  type Reading,
} from "./forecast.ts";
import { timeLabel } from "./weather.ts";

import { hourly, regional, market, weatherPath } from "./region.ts";
export function useOutlook(
  base: string,
  replay: boolean,
  clock: number,
  stations?: Feature[],
) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Outlook | null>();
  const [selected, select] = useState<number>();
  const enabled = open && !replay;
  useEffect(() => {
    if (!enabled) {
      setData(undefined);
      select(undefined);
      return;
    }
    const cancel = new AbortController();
    let timer: number;
    async function check() {
      let result: Outlook | null = null;
      try {
        const r = await fetch(base + weatherPath + "forecast", {
          signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(18000)]),
        });
        if (r.ok) {
          const v = await r.json();
          if (
            !v.error &&
            Array.isArray(v.hours) &&
            Array.isArray(v.sites) &&
            Number.isFinite(v.checked)
          )
            result = v;
        }
      } catch {
        /* Keep failures distinct from a zero forecast. */
      }
      if (cancel.signal.aborted) return;
      setData(result);
      timer = window.setTimeout(check, result ? 900000 : 120000);
    }
    void check();
    return () => {
      cancel.abort();
      window.clearTimeout(timer);
    };
  }, [enabled, base]);
  const now = Math.max(clock, Date.now());
  const hours = enabled && data ? future(data, now) : [];
  const index = Math.max(
    0,
    hours.findIndex((h) => h.end === selected),
  );
  const end = hours[index]?.end;
  const counts = useMemo(
    () => exposure(data?.sites ?? [], stations),
    [data, stations],
  );
  const entries = useMemo<Entry[]>(() => {
    if (!enabled || !data || !end) return [];
    const layer = forecastLayer(
      data,
      end,
      counts,
      Math.max(clock, data.checked),
    );
    return layer.features.length
      ? [{ layer, enabled: true, local: false, status: "current" }]
      : [];
  }, [enabled, data, end, counts, clock]);
  return { open, setOpen, data, hours, index, select, replay, entries };
}
const series = [
  ["demand", "Demand", "var(--accent)"],
  ["wind", "Wind", "#649fe8"],
  ["solar", "Solar", "var(--gold)"],
] as const;
const format = (v: Reading, suffix = "") =>
  v == null ? "—" : Math.round(v).toLocaleString("en-US") + suffix;
function Chart({ hours, index }: { hours: Hour[]; index: number }) {
  const max = Math.max(
    1,
    ...hours.flatMap((h) => series.map(([key]) => h[key] ?? 0)),
  );
  const x = (i: number) => 4 + (i * 192) / Math.max(1, hours.length - 1);
  const y = (n: number) => 68 - (63 * n) / max;
  return (
    <svg className="forecast-chart" viewBox="0 0 200 74" aria-hidden="true">
      {[5, 36, 68].map((n) => (
        <path key={n} d={`M4 ${n}H196`} stroke="var(--line)" />
      ))}
      <path
        d={`M${x(index)} 0V74`}
        stroke="var(--muted)"
        strokeDasharray="2 2"
      />
      {series
        .filter(([k]) => !hourly || k === "demand")
        .map(([key, , color]) => (
          <g key={key} fill={color}>
            <path
              stroke={color}
              fill="none"
              strokeWidth="1.8"
              d={hours
                .map((h, i) =>
                  h[key] == null
                    ? ""
                    : (hours[i - 1]?.[key] == null ? "M" : "L") +
                      x(i) +
                      " " +
                      y(h[key]),
                )
                .join(" ")}
            />
            {hours.map(
              (h, i) =>
                h[key] != null && (
                  <circle
                    key={i}
                    cx={x(i)}
                    cy={y(h[key])}
                    r={i === index ? 3 : 1.1}
                  />
                ),
            )}
          </g>
        ))}
    </svg>
  );
}

export function ForecastPanel({
  view: v,
  inspect,
}: {
  view: ReturnType<typeof useOutlook>;
  inspect: (layer: Layer, feature: LayerFeature) => void;
}) {
  const { hours, index, data, entries } = v;
  const h = hours[index];
  const layer = entries[0]?.layer;
  const features = layer?.layerVersion === 2 ? layer.features : [];
  const peak = hours.reduce<Hour | undefined>(
    (best, h) =>
      h.demand != null && h.demand > (best?.demand ?? 0) ? h : best,
    undefined,
  );
  const ramp = largestRamp(hours);
  const worst = features.reduce<LayerFeature | undefined>(
    (best, f) => (f.value > (best?.value ?? 0) ? f : best),
    undefined,
  );
  return (
    <details
      className="community outlook"
      open={v.open}
      onToggle={(e) => v.setOpen(e.currentTarget.open)}
    >
      <summary>
        Grid forecast <span>24 h</span>
      </summary>
      {v.replay ? (
        <small>Return to Live for the current forecast.</small>
      ) : !h || !data ? (
        <small role="status">
          {data === undefined
            ? "Loading forecasts…"
            : "Forecast unavailable or expired."}
        </small>
      ) : (
        <>
          <div className="forecast-time">
            <small>{market} · Hour ending</small>
            <strong>{timeLabel(h.end)}</strong>
          </div>
          <Chart hours={hours} index={index} />
          <input
            type="range"
            min="0"
            max={hours.length - 1}
            value={index}
            aria-label="Forecast hour ending"
            aria-valuetext={timeLabel(h.end)}
            onChange={(e) => v.select(hours[e.target.valueAsNumber].end)}
          />
          <div className="forecast-table">
            {series
              .filter(([k]) => !hourly || k === "demand")
              .map(([key, title, color]) => (
                <div key={key}>
                  <i style={{ background: color }} />
                  {title}
                  <b>{format(h[key], " MW")}</b>
                </div>
              ))}
            {!hourly && (
              <div>
                Net load<b>{format(net(h), " MW")}</b>
              </div>
            )}
          </div>
          {hours.some(
            (h) =>
              h.demand == null ||
              (!hourly && (h.wind == null || h.solar == null)),
          ) && (
            <small role="status">
              Partial {market} coverage. Only published hours are shown.
            </small>
          )}
          {peak && (
            <button
              className="forecast-peak"
              onClick={() => v.select(peak.end)}
            >
              Peak demand · {format(peak.demand, " MW")}
              <small>{timeLabel(peak.end)} →</small>
            </button>
          )}
          {ramp && (
            <button
              className="forecast-peak"
              onClick={() => v.select(ramp.end)}
            >
              Largest net rise · +{format(ramp.mw, " MW")}
              <small>One hour to {timeLabel(ramp.end)} →</small>
            </button>
          )}
          <small>
            {hourly
              ? "EIA day-ahead demand only. Renewable forecasts are unavailable."
              : "Wind and solar show generation potential. Net load subtracts both from demand. Gaps indicate missing data."}
          </small>
          <h4>Storm outage risk</h4>
          <small>
            Experimental · {features.filter((f) => f.value > 0).length} of{" "}
            {data.expected} NWS points rated
          </small>
          {worst ? (
            <p>
              <i style={{ background: colors[worst.value] }} />
              {levels[worst.value]} ·{" "}
              {features
                .filter((f) => f.value === worst.value)
                .map((f) => f.label)
                .join(", ")}
            </p>
          ) : (
            <small>Risk unavailable for this hour.</small>
          )}
          {layer && (
            <select
              value=""
              aria-label="Inspect forecast location"
              onChange={(e) => {
                const f = features.find((f) => f.id === e.target.value);
                if (f) inspect(layer, f);
              }}
            >
              <option value="" disabled>
                Inspect a location…
              </option>
              {features.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label} · {levels[f.value]}
                </option>
              ))}
            </select>
          )}
          <small>
            Point colors show gust and thunder exposure. They do not predict
            individual outages. Check{" "}
            <a href="https://www.weather.gov/" target="_blank" rel="noreferrer">
              NWS warnings
            </a>
            .
          </small>
          <details className="forecast-notes">
            <summary>Method and updates</summary>
            <small>
              High at 58+ mph gusts or 40+ mph with 50%+ thunder. Elevated at
              40+ mph or 30%+ thunder. Lower otherwise. Gray means missing
              inputs.
            </small>
            <small>
              {market} demand {regional ? "retrieved" : ""} ·{" "}
              {data.demandUpdated
                ? timeLabel(data.demandUpdated)
                : "Unavailable"}
            </small>
            {!hourly && (
              <small>
                Wind and solar {regional ? "retrieved" : ""} ·{" "}
                {data.renewablesUpdated
                  ? timeLabel(data.renewablesUpdated)
                  : "Unavailable"}
              </small>
            )}
            <small>
              Checked {timeLabel(data.checked)}. Map readings and replay clock
              stay live.
            </small>
          </details>
        </>
      )}
    </details>
  );
}

export function ForecastDetails({ feature: f }: { feature: ForecastFeature }) {
  return (
    <div className="layer-details">
      <h3>{f.label}</h3>
      <p>
        Forecast · Hour ending
        <br />
        {timeLabel(f.end)}
      </p>
      <strong>{levels[f.value]}</strong>
      <p>Storm outage risk · Experimental</p>
      <div className="forecast-table">
        {(
          [
            ["Temperature", f.temp, "°F"],
            ["Wind", f.wind, " mph"],
            ["Gust", f.gust, " mph"],
            ["Thunder", f.thunder, "%"],
            ["Cloud cover", f.cloud, "%"],
          ] as const
        ).map(([label, value, unit]) => (
          <div key={label}>
            {label}
            <b>{format(value, unit)}</b>
          </div>
        ))}
      </div>
      {f.temp != null && (
        <small>
          Local temperature · {format(Math.abs(f.temp - 65), "°F")}{" "}
          {f.temp >= 65 ? "above" : "below"} a 65°F baseline for{" "}
          {f.temp >= 65 ? "cooling" : "heating"} demand.
        </small>
      )}
      {f.substations != null && (
        <p>
          {f.substations} mapped substations within 10 miles. Proximity alone
          does not establish impact.
        </p>
      )}
      <small>NWS point forecast · Updated {timeLabel(f.issued)}</small>
      <small>
        Pulsix uses forecast gusts and thunder as an exposure indicator. Outage
        probability is unknown.
      </small>
    </div>
  );
}
