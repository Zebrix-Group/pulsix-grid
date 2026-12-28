import { useEffect, useRef, useState } from "react";
import { Activity, ArrowUpRight, MapPin, X } from "lucide-react";
import { ct } from "./model.ts";
import { ids, markets, market, region, regional } from "./region.ts";
import "./research.css";

const id = regional ? region : "ercot";
const snapshot = import.meta.env.BASE_URL + "api/research/" + id;

export function ForecastMarket() {
  return (
    <select
      className="ai-market"
      aria-label="AI Forecast market"
      value={region}
      onChange={(e) =>
        location.assign(
          import.meta.env.BASE_URL + "?region=" + e.target.value + "&ai=1",
        )
      }
    >
      {region === "national" && (
        <option value="national" disabled>
          AI Forecast by market
        </option>
      )}
      {ids.map((k) => (
        <option key={k} value={k}>
          {markets[k].label}
        </option>
      ))}
    </select>
  );
}

const sources = {
  total: "Total generation",
  demand: "Electricity demand",
  oil: "Oil",
  geothermal: "Geothermal",
  solar: "Solar",
  wind: "Wind",
  gas: "Natural gas",
  coal: "Coal & lignite",
  nuclear: "Nuclear",
  hydro: "Hydro",
  other: "Other",
  discharge: "Storage discharge",
  charge: "Storage charging",
};
type Fuel = keyof typeof sources;
const filters: Partial<Record<Fuel, string>> = {
  total: "",
  solar: "Solar",
  wind: "Wind",
  gas: "Natural Gas",
  coal: "Coal",
  nuclear: "Nuclear",
  hydro: "Hydroelectric",
  discharge: "Batteries",
  charge: "Batteries",
};
const models = {
  weather: "Chronos-2 + weather",
  chronos: "Chronos-2",
  timesfm: "TimesFM 2.5",
  bolt: "Chronos-Bolt Small",
  hold: "Last reading",
  iso: market,
};
type Model = keyof typeof models;
type Values = Partial<Record<Fuel, number | null>>;
type Target = {
  end: number;
  models: Partial<Record<Model, Values>>;
  iso: Values;
  actual?: Values;
};
type Issue = {
  issued: number;
  cutoff: number;
  isoUpdated: number | null;
  targets: Target[];
};
type Snapshot = {
  market: string;
  version: string;
  latest: Issue;
  recent: Issue[];
  sites: number;
  renewableSource?: string | null;
  board: Record<Fuel, { model: Model; n: number; mae: number | null }[]>;
};
const fmt = (n?: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 });
export const deepForecast =
  new URLSearchParams(location.search).get("ai") === "1";
const names: Model[] = ["weather", "chronos", "timesfm", "bolt", "iso", "hold"];

function Research({
  data,
  focus,
}: {
  data: Snapshot;
  focus: (t: string) => void;
}) {
  const [selected, select] = useState<Fuel>("solar");
  const [step, choose] = useState(0);
  const { latest, board, sites } = data;
  const fuel = Object.hasOwn(board, selected) ? selected : "solar";

  const chosen = latest.targets[step];
  const choices = names.filter((n) =>
    n === "iso"
      ? Object.hasOwn(chosen.iso, fuel)
      : n === "weather" || Object.hasOwn(chosen.models, n),
  );
  const bars = choices.map((n) => ({
    n,
    v: (n === "iso" ? chosen.iso : chosen.models[n])?.[fuel],
  }));
  const peak = Math.max(1, ...bars.map((b) => b.v ?? 0));
  const count = board[fuel]?.[0]?.n ?? 0;
  const plant = filters[fuel];
  const recent = data.recent
    .filter((r) => r.targets[0].actual?.[fuel] != null)
    .slice(-6)
    .reverse();
  const stale = Date.now() - latest.issued > 90 * 60000;
  return (
    <>
      <div className="ai-meta">
        {stale && <b>Stale forecast · </b>}Issued {ct(latest.issued, true)} · MW
        {regional && (
          <>
            <br />
            U.S. EIA-930 readings through {ct(latest.cutoff, true)} · delayed
          </>
        )}
      </div>
      <div className="ai-filter">
        <select
          aria-label="Forecast series"
          value={fuel}
          onChange={(e) => select(e.target.value as Fuel)}
        >
          {Object.entries(sources)
            .filter(([key]) => Object.hasOwn(board, key))
            .map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
        </select>
        {plant !== undefined && (
          <button onClick={() => focus(plant)}>
            <MapPin size={15} />
            {plant ? "Show plants" : "All plants"}
          </button>
        )}
      </div>
      <div className="ai-kicker">Delivery hour ending · {market} time</div>
      <div className="ai-tabs">
        {latest.targets.map((t, i) => (
          <button
            key={t.end}
            onClick={() => choose(i)}
            aria-pressed={step === i}
          >
            {ct(t.end)}
          </button>
        ))}
      </div>
      <div className="ai-compare">
        {bars.map(({ n, v }) => (
          <div key={n} className={"ai-bar " + n}>
            <span>{models[n]}</span>
            <strong>
              {fmt(v)}
              {v != null && " MW"}
            </strong>
            <div>
              <i style={{ width: ((v ?? 0) / peak) * 100 + "%" }} />
            </div>
          </div>
        ))}
      </div>
      <p>
        {sites ? (
          <>
            Weather uses temperature, wind and cloud cover at {sites} regional
            locations.
          </>
        ) : (
          "Weather inputs incomplete. Weather run unavailable."
        )}{" "}
        {choices.includes("iso")
          ? chosen.iso[fuel] == null
            ? `${market} forecast unavailable at issue time.`
            : fuel === "demand"
              ? "Day-ahead demand forecast via U.S. EIA-930."
              : `${data.renewableSource ?? market} renewable forecasts can differ from dispatch.`
          : `No matching ${market} forecast in this feed.`}
        {regional &&
          (fuel === "charge" || fuel === "discharge") &&
          " Storage shows the direction of reported net flows."}
      </p>
      <div className="ai-rule">
        <h3>Model leaderboard</h3>
        <span>7 days · {count} matched</span>
      </div>
      <a
        className="models-link"
        href={
          import.meta.env.BASE_URL +
          "?models=1&region=" +
          region +
          "&series=" +
          fuel
        }
      >
        Explore forecasts vs actuals <ArrowUpRight size={16} />
      </a>
      <p>
        First full hour after each issue · mean absolute error in MW · lower is
        better
      </p>
      {count > 0 ? (
        <ol>
          {board[fuel].map((row) => (
            <li key={row.model}>
              <span>{models[row.model]}</span>
              <strong>{fmt(row.mae)} MW</strong>
            </li>
          ))}
        </ol>
      ) : (
        <div className="ai-wait">
          Collecting actuals. Rankings start when all comparisons have a
          complete delivery hour.
        </div>
      )}
      {recent.length > 0 && (
        <>
          <h3>Forecasts vs actuals</h3>
          <div className="ai-scroll">
            <table>
              <caption>
                First full hour · MW · latest six complete observations
              </caption>
              <thead>
                <tr>
                  <th>Hour ending</th>
                  <th>Weather¹</th>
                  <th>Chronos-2</th>
                  {choices.includes("timesfm") && <th>TimesFM 2.5</th>}
                  {choices.includes("bolt") && <th>Chronos-Bolt</th>}
                  {choices.includes("iso") && <th>{market}</th>}
                  <th>Actual</th>
                </tr>
              </thead>
              <tbody>
                {recent.map(({ targets: [t] }) => (
                  <tr key={t.end}>
                    <th>{ct(t.end, true)}</th>
                    <td>{fmt(t.models.weather?.[fuel])}</td>
                    <td>{fmt(t.models.chronos?.[fuel])}</td>
                    {choices.includes("timesfm") && (
                      <td>{fmt(t.models.timesfm?.[fuel])}</td>
                    )}
                    {choices.includes("bolt") && (
                      <td>{fmt(t.models.bolt?.[fuel])}</td>
                    )}
                    {choices.includes("iso") && <td>{fmt(t.iso[fuel])}</td>}
                    <td>{fmt(t.actual?.[fuel])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>¹ Chronos-2 with weather inputs.</p>
        </>
      )}
      <details>
        <summary>How to read these forecasts</summary>
        <p>
          {regional
            ? "U.S. EIA-930 hourly generation and demand"
            : "ERCOT fuel mix"}{" "}
          through {ct(latest.cutoff, true)}.{" "}
          {latest.isoUpdated && (
            <>
              ERCOT wind and solar outlook updated {ct(latest.isoUpdated, true)}
              .{" "}
            </>
          )}
          Weather from NOAA Aviation Weather Center and NWS.
        </p>
        {choices.includes("timesfm") && (
          <p>
            Google TimesFM 2.5 and Amazon Chronos-Bolt Small use the same power
            history as Chronos-2. Only Chronos-2 + weather sees weather data.
            Rankings use hours with results from every listed model.
          </p>
        )}
        <p>
          {regional
            ? "Models forecast across the reporting delay from 36 hours of history. Fuel readings can arrive the following day."
            : "Hourly means of twelve five-minute samples."}{" "}
          Each source and total is forecast independently. Total excludes
          storage and may differ from the sum.{" "}
          {regional
            ? "Solar models set fully dark hours to zero."
            : "Solar models apply a daylight ceiling."}{" "}
          The map filters regional plants by technology. No individual plant
          output is inferred.
        </p>
        <p>
          Research only. Preliminary actuals and predictions are unsuitable for
          dispatch, trading or settlement.
        </p>
        <a href={snapshot} target="_blank" rel="noreferrer">
          Open research snapshot ↗
        </a>
      </details>
    </>
  );
}

export function AIForecast({ focus }: { focus: (tech: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(
    () => new URLSearchParams(location.search).get("ai") === "1",
  );
  const [data, setData] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    if (deepForecast) {
      const url = new URL(location.href);
      url.searchParams.delete("ai");
      history.replaceState(history.state, "", url);
    }
    const stop = new AbortController();
    async function load() {
      try {
        const response = await fetch(snapshot, {
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(14000)]),
        });
        if (!response.ok) throw Error();
        const d = await response.json();
        if (
          d?.market !== market ||
          d.version !== id + "-v1" ||
          d.latest?.targets?.length !== 3 ||
          !d.board?.solar
        )
          throw Error();
        if (!stop.signal.aborted) {
          setData(d);
          setFailed(false);
        }
      } catch {
        if (!stop.signal.aborted) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(load, 180000);
    return () => {
      clearInterval(timer);
      stop.abort();
    };
  }, [open]);
  return (
    <>
      <button
        className="ai-launch"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <Activity size={17} />
        AI Forecast <small>Research</small>
        <ArrowUpRight size={15} />
      </button>
      <dialog
        className="ai-panel"
        ref={dialog}
        aria-labelledby="ai-title"
        onClose={() => setOpen(false)}
      >
        <button
          aria-label="Close AI Forecast"
          className="close"
          onClick={() => dialog.current?.close()}
        >
          <X size={22} />
        </button>
        <div className="ai-kicker">Pulsix Grid / {market} · Research</div>
        <div className="ai-heading">
          <h2 id="ai-title">AI Forecast</h2>
          <ForecastMarket />
        </div>
        {failed && (
          <p role="status">
            Forecast update unavailable.{" "}
            {data ? "Last report shown." : "Retrying shortly."}
          </p>
        )}
        {data ? (
          <Research
            data={data}
            focus={(t) => {
              dialog.current?.close();
              focus(t);
            }}
          />
        ) : (
          !failed && <p role="status">Checking the latest model run…</p>
        )}
      </dialog>
    </>
  );
}
