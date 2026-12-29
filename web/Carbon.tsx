import { useEffect, useState } from "react";
import { ChevronDown, Leaf } from "lucide-react";
import {
  ids,
  markets,
  region as place,
  switchRegion,
  carbonView,
  type ISO,
} from "./region.ts";

// States without reports never open this panel.
const region = place as ISO | "national";
import { ct, display } from "./model.ts";
import {
  carbonAt,
  carbonTimeline,
  share,
  type CarbonReport,
} from "./carbon.ts";
import "./carbon.css";

const hour = 3600000;
const utc = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const national = region === "national";

export function Carbon() {
  const [report, setReport] = useState<CarbonReport>();
  const [error, fail] = useState(false);
  const [stamp, select] = useState<number | undefined>(
    Number(carbonView) || undefined,
  );
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const r = await fetch(import.meta.env.BASE_URL + "api/carbon", {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(16000),
          ]),
        });
        if (!r.ok) throw Error();
        const data: CarbonReport = await r.json();
        if (
          data.units !== "gCO2/kWh" ||
          !Array.isArray(data.areas?.national) ||
          !ids.every((k) => Array.isArray(data.areas[k]))
        )
          throw Error();
        if (controller.signal.aborted) return;
        if (!data.error || data.areas[region].length) setReport(data);
        fail(data.error);
      } catch {
        if (!controller.signal.aborted) fail(true);
      }
    }
    void refresh();
    const timer = setInterval(refresh, 900000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);
  const series = report ? carbonTimeline(report, region) : [];
  const latest = series.at(-1);
  const point = series.find((p) => p.end === stamp) ?? latest;
  const age = point ? Math.floor((Date.now() - point.end) / hour) : 0;
  const title = national ? "Lower 48" : "Generation";
  const others =
    national && point && report
      ? ids.map((id) => ({ id, reading: carbonAt(report, id, point.end) }))
      : [];
  const high = Math.max(1, ...others.map((x) => x.reading?.intensity ?? 0));
  const max = Math.max(1, ...series.map((p) => p.intensity));
  const step =
    234 / Math.max(1, ((latest?.end ?? 0) - (series[0]?.end ?? 0)) / hour);
  return (
    <details className="carbon" open={!!carbonView}>
      <summary>
        <span className="carbon-name">
          <Leaf size={14} />
          Carbon intensity
          <ChevronDown size={14} />
        </span>
        {point ? (
          <>
            <span className="carbon-kpi">
              <b>{display(point.intensity)}</b> g CO₂/kWh ·{" "}
              {national ? "US48 est." : "est."}
            </span>
            <span className={error || age > 36 ? "carbon-warn" : ""}>
              {point !== latest ? "History" : error ? "Cached" : age + "h ago"}{" "}
              ·{" "}
              {national ? utc.format(point.end) + " UTC" : ct(point.end, true)}
            </span>
            {point.unmodeledMWh >= 0.1 * point.generationMWh && (
              <span className="carbon-warn">
                {share(point, point.unmodeledMWh)} of output lacks a factor
              </span>
            )}
          </>
        ) : (
          <span>
            {error || report ? "No recent fuel mix" : "Loading fuel mix…"}
          </span>
        )}
      </summary>
      {stamp && point && stamp !== point.end && (
        <div className="carbon-warn">
          Requested hour unavailable. Showing latest.
        </div>
      )}
      {error && (
        <div className="carbon-warn" role="status">
          Fuel mix refresh failed.
        </div>
      )}
      {point && (
        <>
          <div className="carbon-split">
            <strong>{title} · hourly estimate</strong>
            <button
              disabled={point === latest && !stamp}
              onClick={() => select(undefined)}
            >
              Latest
            </button>
          </div>
          <svg
            className="carbon-history"
            viewBox="0 0 240 44"
            role="img"
            aria-label={
              title +
              " carbon intensity, " +
              series.length +
              " hourly estimates in grams of CO₂ per kWh"
            }
          >
            {series.map((p) => (
              <rect
                key={p.end}
                x={235 - (step * (latest!.end - p.end)) / hour}
                y={43 - (40 * p.intensity) / max}
                width={Math.min(4, step * 0.8)}
                height={Math.max(1, (40 * p.intensity) / max)}
                rx={1}
                opacity={p === point ? 1 : 0.42}
              />
            ))}
          </svg>
          <input
            type="range"
            aria-label="Carbon history"
            aria-valuetext={
              new Date(point.end).toUTCString() +
              ", " +
              display(point.intensity) +
              " grams CO₂ per kWh"
            }
            min={0}
            max={series.length - 1}
            value={series.indexOf(point)}
            onChange={(e) => select(series[e.target.valueAsNumber].end)}
            disabled={series.length < 2}
          />
          <div>Hour ending · independent of map replay</div>
          {national && (
            <div className="carbon-compare">
              <div className="carbon-split">
                <strong>All markets · g CO₂/kWh</strong>
                <span>Unmodeled</span>
              </div>
              {others.map(({ id, reading }) => (
                <button
                  key={id}
                  onClick={() => switchRegion(id, point.end)}
                  title={"Explore " + markets[id].label}
                >
                  <span>{markets[id].label}</span>
                  <span className="carbon-track">
                    <span
                      style={{
                        width:
                          (reading ? (100 * reading.intensity) / high : 0) +
                          "%",
                      }}
                    />
                  </span>
                  <b>{display(reading?.intensity)}</b>
                  <span
                    className={
                      reading &&
                      reading.unmodeledMWh >= 0.1 * reading.generationMWh
                        ? "carbon-warn"
                        : ""
                    }
                  >
                    {reading ? share(reading, reading.unmodeledMWh) : "—"}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="carbon-split">
            <span>{title} · fossil share</span>
            <b>{share(point, point.fossilMWh)}</b>
          </div>
          <div className="carbon-split">
            <span>Unmodeled generation</span>
            <b>{share(point, point.unmodeledMWh)}</b>
          </div>
        </>
      )}
      <p>
        Estimated direct CO₂ from coal, gas and oil per kWh generated. Unmodeled
        fuels can make the estimate too low. Imports and standalone storage are
        excluded.
      </p>
      <a
        href="https://www.eia.gov/electricity/930-content/about.html"
        target="_blank"
        rel="noreferrer"
      >
        EIA-930 mix ↗
      </a>{" "}
      ·{" "}
      <a
        href="https://www.eia.gov/tools/faqs/faq.php?id=74&t=11"
        target="_blank"
        rel="noreferrer"
      >
        2023 US factors ↗
      </a>
    </details>
  );
}
