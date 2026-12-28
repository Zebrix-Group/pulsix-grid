import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, X } from "lucide-react";
import { ids, markets } from "./region.ts";
import {
  priceMarkets,
  priceWatch,
  scenarios,
  solarScenario,
  threshold,
  type PriceMarket,
} from "./impact.ts";
import type { Feeds } from "./model.ts";
import type { useRadar } from "./Radar.tsx";
import "./impact.css";

const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const num = (mw: number) =>
  mw.toLocaleString("en-US", { maximumFractionDigits: 1 });
type Radar = ReturnType<typeof useRadar>;

function Market({ id, now }: { id: PriceMarket; now: number }) {
  const [feeds, setFeeds] = useState<Feeds | null>();
  const spec = priceMarkets[id];
  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    async function load() {
      let value: Feeds | null = null;
      try {
        const response = await fetch(
          import.meta.env.BASE_URL + "api/" + spec.route,
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(22000),
            ]),
          },
        );
        if (response.ok) value = await response.json();
      } catch {
        /* Discard stale watch when market access fails. */
      }
      if (controller.signal.aborted) return;
      setFeeds(value);
      timer = window.setTimeout(load, 90000);
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [spec]);
  const { prices, reserve, dayAhead } = priceWatch(feeds ?? undefined, id, now);
  if (feeds === undefined) return <p>Checking {markets[id].label}…</p>;
  return (
    <>
      {prices ? (
        <>
          <small>
            {markets[id].label} · {clock(prices.at)} to{" "}
            {clock(prices.at + 1800000)} UTC · $/MWh
            {prices.partial ? " · Partial coverage" : ""}
          </small>
          <table>
            <thead>
              <tr>
                <th>Location</th>
                <th>Latest</th>
                <th>Trend +30</th>
                <th>DA</th>
                <th>Watch</th>
              </tr>
            </thead>
            <tbody>
              {prices.locations.map((p) => {
                const da = dayAhead?.[p.name];
                const high =
                  da != null && Number.isFinite(da) && da >= threshold;
                return (
                  <tr key={p.name}>
                    <th>{p.name}</th>
                    <td>{p.rt.toFixed(2)}</td>
                    <td>{p.end.toFixed(2)}</td>
                    <td>
                      {da != null && Number.isFinite(da) ? da.toFixed(2) : "—"}
                    </td>
                    <td
                      className={
                        p.crossing || p.rt >= threshold || high ? "flag" : ""
                      }
                    >
                      {p.rt >= threshold
                        ? "High now"
                        : p.crossing
                          ? "By " + clock(p.crossing)
                          : high
                            ? "High DA"
                            : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      ) : (
        <p>
          Price outlook unavailable. Three consecutive, fresh price intervals
          are required.
        </p>
      )}
      {reserve && (
        <small>
          {spec.reserve} · {num(reserve[1])} MW at {clock(reserve[0])} UTC
        </small>
      )}
      <small>
        Watch threshold · ${threshold}/MWh. Latest is the flat baseline. Trend
        extends the last three real-time prices with fading momentum. DA is the
        published day-ahead price for the target hour. These are separate market
        signals. Spike prediction skill is unverified.
      </small>
    </>
  );
}

function Report({ radar: r }: { radar: Radar }) {
  const regions = useMemo(
    () => new Set(r.selected.map((s) => s.region)),
    [r.selected],
  );
  const [filter, choose] = useState("all");
  const [level, setLevel] = useState<(typeof scenarios)[number]>(50);
  const sites = useMemo(
    () => r.selected.filter((s) => filter === "all" || s.region === filter),
    [filter, r.selected],
  );
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  const scan = r.latest;
  const report = useMemo(
    () => (scan ? solarScenario(sites, scan, r.path, now, level) : null),
    [sites, scan, r.path, now, level],
  );
  const available = ids.filter(
    (k): k is PriceMarket =>
      (filter === "all" || k === filter) &&
      regions.has(k) &&
      Object.hasOwn(priceMarkets, k),
  );
  const [preferred, setMarket] = useState<PriceMarket>("texas");
  const market = available.includes(preferred) ? preferred : available[0];
  return (
    <>
      <div className="impact-tools">
        <label>
          Solar fleet
          <select value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="all">
              All selected · {r.selected.length.toLocaleString()}
            </option>
            {ids
              .filter((k) => regions.has(k))
              .map((k) => (
                <option key={k} value={k}>
                  {markets[k].label}
                </option>
              ))}
            {regions.has("other") && (
              <option value="other">Other plants</option>
            )}
          </select>
        </label>
        <label>
          Assumed output reduction
          <select
            value={level}
            onChange={(e) => setLevel(Number(e.target.value) as typeof level)}
          >
            {scenarios.map((k) => (
              <option key={k} value={k}>
                {k}% under echoes
              </option>
            ))}
          </select>
        </label>
      </div>
      {report && scan ? (
        <>
          <small>
            Scan window · {new Date(scan.at).toISOString().slice(0, 10)} ·{" "}
            {clock(scan.at)}–{clock(scan.at + 1800000)} UTC
          </small>
          <div className="impact-stats">
            <div>
              Peak loss
              <strong>
                {num(report.peak)} <i>MW</i>
              </strong>
            </div>
            <div>
              Energy loss
              <strong>
                {num(report.energy)} <i>MWh</i>
              </strong>
            </div>
            <div>
              Max ramp up
              <strong>
                {num(report.up)} <i>MW</i>
              </strong>
            </div>
            <div>
              Max ramp down
              <strong>
                {num(report.down)} <i>MW</i>
              </strong>
            </div>
          </div>
          {report.peak === 0 ? (
            <p>
              No daytime solar sites under modeled strong echoes in this window.
            </p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>UTC</th>
                  <th>Sites</th>
                  <th>Loss · MW</th>
                  <th>Ramp · MW</th>
                </tr>
              </thead>
              <tbody>
                {report.points.map((p, i) => (
                  <tr
                    key={p.at}
                    className={i > 0 && p.at <= now ? "elapsed" : ""}
                  >
                    <th>
                      {clock(p.at)}
                      {!i ? " •" : ""}
                    </th>
                    <td>{p.count}</td>
                    <td>
                      <span
                        className="loss-bar"
                        style={{
                          width: Math.round((50 * p.loss) / report.peak) + "%",
                        }}
                      />
                      {num(p.loss)}
                    </td>
                    <td>{i ? (p.delta > 0 ? "+" : "") + num(p.delta) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <small>
            Compared with estimated clear-sky output at the affected sites. Site
            counts are snapshots at each interval. Five-minute ramps show the
            net change in replacement supply for this selection. Positive means
            more supply, negative means less. Totals include elapsed intervals
            since the scan.
          </small>
          <small>
            Unmatched echoes stay in place.{" "}
            {r.path?.tracked ? "" : "No reliable motion detected. "}These
            scenarios exclude other grid changes and transmission constraints.
            They cannot establish actual losses or reserve obligations.
          </small>
        </>
      ) : (
        <p>
          {sites.length
            ? "Waiting for recent radar scans 10–15 minutes apart."
            : "Select a market with solar sites."}
        </p>
      )}
      <div className="price-title">
        <h3>Price spike watch</h3>
        {!!market && (
          <select
            aria-label="Price market"
            value={market}
            onChange={(e) => setMarket(e.target.value as PriceMarket)}
          >
            {available.map((k) => (
              <option key={k} value={k}>
                {markets[k].label}
              </option>
            ))}
          </select>
        )}
      </div>
      {market ? (
        <Market key={market} id={market} now={now} />
      ) : (
        <p>
          Price watch currently supports ERCOT, MISO and SPP. Select one of
          these markets to view its outlook.
        </p>
      )}
    </>
  );
}

export function Impact({ radar }: { radar: Radar }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="impact-open"
        onClick={() => {
          radar.live();
          setOpen(true);
          ref.current?.showModal();
        }}
      >
        <Activity />
        Grid impact · 30 min
      </button>
      <dialog
        className="impact"
        ref={ref}
        aria-labelledby="impact-title"
        onClose={() => setOpen(false)}
      >
        <div className="impact-heading">
          <div>
            <small>EXPERIMENTAL · LATEST SCAN</small>
            <h2 id="impact-title">Storm impact outlook</h2>
          </div>
          <button
            aria-label="Close outlook"
            onClick={() => ref.current?.close()}
          >
            <X />
          </button>
        </div>
        {open && <Report radar={radar} />}
      </dialog>
    </>
  );
}
