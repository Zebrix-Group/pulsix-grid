import { memo, useMemo, useState } from "react";
import { Activity, ChevronRight, House, Building2 } from "lucide-react";
import {
  intervalRows,
  intervalTime,
  delayed,
  usage,
  type MeterTwin,
} from "./meter.ts";

const fmt = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const dateLabel = (s: string) =>
  new Date(s + "T12:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
export function Portfolio({
  sites,
  select,
  active,
  unavailable,
}: {
  sites: MeterTwin[];
  select: (site: MeterTwin) => void;
  active?: string;
  unavailable: number;
}) {
  if (!sites.length && !unavailable) return null;
  return (
    <section className="portfolio">
      <div className="meterHeading">
        <Activity size={15} /> Metered twins{" "}
        <small>
          {sites.reduce((s, t) => s + t.meter.days[0].channels.length, 0)}{" "}
          meters
        </small>
      </div>
      {sites.map((t, i) => {
        const day = t.meter.days[0],
          u = usage(day);
        return (
          <button
            className="meterRow"
            aria-pressed={t.key === active}
            key={t.key}
            onClick={() => select(t)}
          >
            {t.meter.scope === "Home" ? (
              <House size={16} />
            ) : (
              <Building2 size={16} />
            )}
            <span>
              <b>
                {i + 1} · {t.name}
              </b>
              <small className={delayed(day.date) ? "warn" : ""}>
                {dateLabel(day.date)} · {fmt(u.kwh)} kWh
                {u.estimated.size ? "*" : ""}
                {delayed(day.date) ? " · Delayed" : ""}
              </small>
            </span>
            <ChevronRight size={14} />
          </button>
        );
      })}
      {sites.some((t) => usage(t.meter.days[0]).estimated.size > 0) && (
        <small className="warn">* Includes estimated intervals</small>
      )}
      {unavailable > 0 && (
        <small role="status" className="warn">
          Private meter data unavailable for {unavailable}{" "}
          {unavailable === 1 ? "site" : "sites"}.
        </small>
      )}
    </section>
  );
}
// Table adapted from FlashBoard ResultView. Copyright (c) 2026 Flashboard contributors.
// MIT license, see LICENSE. Reuse the trace values, including the combined estimate flags.
const readings = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const Intervals = memo(function Intervals({
  day,
  channel,
  result,
}: {
  day: MeterTwin["meter"]["days"][number];
  channel: number;
  result: ReturnType<typeof usage>;
}) {
  const [open, setOpen] = useState(false);
  const label =
    day.date + " · " + (channel < 0 ? "All meters" : "M" + (channel + 1));
  return (
    <details
      className="intervals"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Interval data · {result.kw.length} readings</summary>
      {open && (
        <div
          key={label}
          tabIndex={0}
          role="region"
          aria-label={label + " interval data"}
        >
          <table>
            <caption>{label} · 15 min</caption>
            <thead>
              <tr>
                <th scope="col">Start</th>
                <th scope="col">Avg kW</th>
                <th scope="col">Import kWh</th>
                <th scope="col">Quality</th>
              </tr>
            </thead>
            <tbody>
              {intervalRows(day, result).map((row, i) => (
                <tr key={i}>
                  <th scope="row">{row.start}</th>
                  <td>{readings.format(row.kw)}</td>
                  <td>{readings.format(row.kwh)}</td>
                  <td className={row.quality === "Estimated" ? "warn" : ""}>
                    {row.quality}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
});

export function MeterPanel({
  t,
  zoom,
}: {
  t: MeterTwin;
  zoom: (level: number) => void;
}) {
  const { meter: m } = t;
  const [date, setDate] = useState(""),
    [channel, setChannel] = useState(-1),
    [index, inspect] = useState<number>();
  const d = m.days.find((x) => x.date === date) ?? m.days[0];
  const trend = m.days.map((x) => ({ day: x, ...usage(x, channel) })).reverse();
  const maxDaily = Math.max(...trend.map((x) => x.kwh), 1);
  const u = useMemo(() => usage(d, channel), [d, channel]),
    at = index !== undefined && index < u.kw.length ? index : u.peakIndex;
  return (
    <section className="meterView">
      <h3>{t.name}</h3>
      <small>
        {m.scope} · {d.channels.length}{" "}
        {d.channels.length === 1 ? "meter" : "meters"} · {m.source}
      </small>
      <div className="meterTools">
        <button onClick={() => zoom(0)}>Region</button>
        <button onClick={() => zoom(12)}>Area</button>
        <button onClick={() => zoom(m.zoom)}>3D twin</button>
      </div>
      <label>
        Usage day
        <select
          aria-label="Usage day"
          value={d.date}
          onChange={(e) => {
            setDate(e.target.value);
            inspect(undefined);
          }}
        >
          {m.days.map((x) => (
            <option key={x.date} value={x.date}>
              {x.date}
              {usage(x).estimated.size ? " *" : ""}
            </option>
          ))}
        </select>
      </label>
      {delayed(m.days[0].date) && (
        <p className="warn">Delayed feed · Last day {m.days[0].date}</p>
      )}
      {d.channels.length > 1 && (
        <div className="meterTools">
          {["All", ...d.channels.map((_, i) => "M" + (i + 1))].map((l, i) => (
            <button
              key={l}
              aria-pressed={channel === i - 1}
              onClick={() => {
                setChannel(i - 1);
                inspect(undefined);
              }}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      <div className="usageValues">
        <div>
          <small>Daily use</small>
          <b>
            {fmt(u.kwh)} <em>kWh</em>
          </b>
        </div>
        <div>
          <small>15-min peak</small>
          <b>
            {fmt(u.peak)} <em>kW</em>
          </b>
        </div>
      </div>
      <div
        className="trace"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          inspect(
            Math.max(
              0,
              Math.min(
                u.kw.length - 1,
                Math.floor(((e.clientX - r.left) / r.width) * u.kw.length),
              ),
            ),
          );
        }}
      >
        {u.kw.map((n, i) => (
          <i
            key={i}
            style={{ height: Math.max(1, (100 * n) / (u.peak || 1)) + "%" }}
            className={
              (u.estimated.has(i) ? "estimate " : "") +
              (i === at ? "current" : "")
            }
          />
        ))}
      </div>
      <input
        type="range"
        aria-label="Inspect 15-minute demand"
        min={0}
        max={u.kw.length - 1}
        value={at}
        onChange={(e) => inspect(+e.target.value)}
      />
      <div className="readout">
        <span>{intervalTime(d, at)}</span>
        <b>{fmt(u.kw[at])} kW</b>
        <span className={u.estimated.has(at) ? "warn" : ""}>
          {u.estimated.has(at) ? "Est." : "Actual"}
        </span>
      </div>
      <p>
        {u.kw.length - u.estimated.size} actual ·{" "}
        <span className={u.estimated.size ? "warn" : ""}>
          {u.estimated.size} estimated
        </span>{" "}
        · Interval start
      </p>
      <Intervals day={d} result={u} channel={channel} />
      {d.channels.length > 1 && (
        <div>
          {d.channels.map((c, i) => (
            <button
              className="breakdown"
              key={i}
              onClick={() => {
                setChannel(i);
                inspect(undefined);
              }}
            >
              <span>Meter {i + 1}</span>
              <span>
                {fmt(usage(d, i).kwh)} kWh{c.estimated.length ? " *" : ""}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="week">
        <small>Daily energy · kWh</small>
        <div>
          {trend.map((x) => {
            const title =
              x.day.date +
              " · " +
              fmt(x.kwh) +
              " kWh" +
              (x.estimated.size ? " · Includes estimates" : "");
            return (
              <button
                aria-pressed={x.day.date === d.date}
                title={title}
                aria-label={title}
                key={x.day.date}
                onClick={() => {
                  setDate(x.day.date);
                  inspect(undefined);
                }}
              >
                <i style={{ height: (x.kwh / maxDaily) * 34 + 2 }} />
                <span>
                  {x.day.date.slice(-2)}
                  {x.estimated.size ? "*" : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p>{m.geometryNote}</p>
      <small>Map grid · 10 m spacing, major lines every 50 m</small>
      <small>
        {m.source === "Synthetic" ? "Demo" : "Private"} · Meter days are
        independent of market price replay.
      </small>
    </section>
  );
}
