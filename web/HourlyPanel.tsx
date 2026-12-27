import type { Feeds, Pair } from "./model.ts";
import { ct, display } from "./model.ts";
import { DirectMarket } from "./DirectMarket.tsx";

export function Trend({
  points,
  at,
  label,
}: {
  points: Pair<number>[];
  at: number;
  label: string;
}) {
  const values = points.map((p) => p[1]);
  if (!values.length) return <small>Waiting for EIA reports…</small>;
  const hi = Math.max(...values),
    lo = Math.min(...values);
  const start = points[0][0],
    span = Math.max(3600000, points.at(-1)![0] - start);
  const x = (t: number) => 5 + (230 * (t - start)) / span;
  const y = (v: number) => 63 - (55 * (v - lo)) / Math.max(hi - lo, 1);
  const picked = points.find((p) => p[0] === at);
  return (
    <div className="hour-graph">
      <div>
        <small>{label}</small>
        <small>{display(hi)} MW peak</small>
      </div>
      <svg
        viewBox="0 0 240 75"
        role="img"
        aria-label={
          label + " from " + display(lo) + " to " + display(hi) + " megawatts"
        }
      >
        {[10, 36, 63].map((h) => (
          <path key={h} d={"M5 " + h + "h230"} stroke="var(--line)" />
        ))}
        <path
          stroke="var(--accent)"
          strokeWidth="2"
          fill="none"
          d={points
            .map(
              ([t, v], i) =>
                (!i || t - points[i - 1][0] !== 3600000 ? "M" : "L") +
                x(t) +
                " " +
                y(v),
            )
            .join("")}
        />
        {picked && (
          <circle cx={x(at)} cy={y(picked[1])} r={3.5} fill="var(--accent)" />
        )}
      </svg>
    </div>
  );
}

export function HourlyPanel({
  readings,
  t,
  replay,
}: {
  readings: Feeds;
  t: number;
  replay: boolean;
}) {
  const rows = readings.demand?.series ?? [];
  const end = rows.findIndex((p) => p[0] === t);
  const point = rows[end],
    previous = rows[end - 1];
  const change =
    point && previous && previous[0] === t - 3600000
      ? point[1] - previous[1]
      : null;
  return (
    <div className="hourly-panel">
      {replay ? (
        <p>Return to Latest for operator prices and reserves.</p>
      ) : (
        <DirectMarket />
      )}
      <small>EIA-930 · Hour ending</small>
      <h3>{ct(t, true)}</h3>
      <Trend points={rows} at={t} label="Hourly demand" />
      <div className="feed">
        Hourly change{" "}
        <b>
          {change != null && change > 0 ? "+" : ""}
          {display(change)} MW
        </b>
      </div>
      {(["demand", "netGeneration", "interchange", "fuel"] as const).map(
        (k, i) => (
          <div className="feed" key={k}>
            {["Demand", "Net generation", "Interchange", "Wind & solar"][i]}
            <small>
              {replay
                ? readings[k]?.series?.some(([stamp]) => stamp === t)
                  ? "Reported"
                  : "No report"
                : ct(readings[k]?.updated, true)}
            </small>
          </div>
        ),
      )}
      <p>
        Hourly averages. Positive interchange means net exports. Generation
        reports can arrive a day after demand. Replay matches exact hours.
      </p>
      <a
        href="https://www.eia.gov/electricity/930-content/about.html"
        target="_blank"
        rel="noreferrer"
      >
        EIA reporting guide ↗
      </a>
    </div>
  );
}
