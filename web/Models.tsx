import { useEffect, useState, useMemo } from "react";
import { ArrowDown, ArrowUp, Download } from "lucide-react";
import { gridHref, ids, markets, region } from "./region.ts";
import {
  keys,
  names,
  colors,
  hourly,
  combine,
  csv,
  HOUR,
  type Row,
  type Key,
  type Data,
} from "./history.ts";
import { Plot, value } from "./ModelPlot.tsx";
import mark from "./pulsix-grid.svg?inline";
import "./models.css";

const labels: Record<string, string> = {
  total: "Total generation",
  demand: "Electricity demand",
  solar: "Solar",
  wind: "Wind",
  gas: "Natural gas",
  nuclear: "Nuclear",
  hydro: "Hydro",
  coal: "Coal",
  oil: "Oil",
  geothermal: "Geothermal",
  biogas: "Biogas",
  biomass: "Biomass",
  other: "Other",
  charge: "Storage charging",
  discharge: "Storage discharge",
};
const stamp = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});
const label = (n: number) => stamp.format(n);
const params = new URLSearchParams(location.search);
const base = import.meta.env.BASE_URL;
const subjects = Object.fromEntries(ids.map((k) => [k, markets[k].label]));
const groups: Record<string, string> = {
  national: "All seven markets",
  ...subjects,
  "caiso-5m": "CAISO · 5 min trial",
};
const idFor = (id: string) => (id === "texas" ? "ercot" : id);
const signed = (n?: number, a?: number) =>
  n == null || a == null ? "—" : (n > a ? "+" : "") + value(n - a);
const sampleType = "5 min readings";
type Detail = {
  region: string;
  through: number;
  samples: Record<number, Record<string, number>>;
};
function save(rows: Row[], market: string, fuel: string, show: Key[]) {
  const url = URL.createObjectURL(
    new Blob([csv(rows, market, fuel, show)], { type: "text/csv" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "pulsix-" + market + "-" + fuel + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Models() {
  const [market, setMarket] = useState(
    params.get("trial") === "caiso" ? "caiso-5m" : region,
  );
  const [fuel, setFuel] = useState(params.get("series") ?? "total");
  const [hours, setHours] = useState(72);
  const [horizon, setHorizon] = useState(
    params.get("interval") === "5m" &&
      ["texas", "caiso", "caiso-5m"].includes(market)
      ? -1
      : 0,
  );
  const [model, setModel] = useState<Key | "all">("all");
  const [hidden, hide] = useState<Key[]>([]);
  const [focus, pick] = useState<number>();
  const [ascending, sort] = useState(false);
  const [data, setData] = useState<Record<string, Data>>({});
  const [failure, fail] = useState("");
  const [detail, setDetail] = useState<Detail>();
  const [refresh, reload] = useState(0);
  const scope = useMemo(
    () => (market === "national" ? ids : [market]),
    [market],
  );
  const five = horizon === -1;
  const feed = market === "texas" ? "ercot" : "caiso";
  const canInspect =
    market === "texas" || market === "caiso-5m" || market === "caiso";
  const route = market === "caiso-5m" ? "caiso" : market;
  useEffect(() => {
    document.title = "Forecasts vs actuals | Pulsix Grid";
    const url = new URL(location.href);
    url.searchParams.set("region", route);
    if (market === "caiso-5m") url.searchParams.set("trial", "caiso");
    else url.searchParams.delete("trial");
    if (five) url.searchParams.set("interval", "5m");
    else url.searchParams.delete("interval");
    if (fuel !== "total") url.searchParams.set("series", fuel);
    else url.searchParams.delete("series");
    history.replaceState(null, "", url);
  }, [route, market, five, fuel]);
  useEffect(() => {
    const stop = new AbortController();
    fail("");
    setDetail(undefined);
    async function get(path: string) {
      const res = await fetch(base + "api/" + path, {
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(22000)]),
      });
      if (!res.ok) throw Error();
      return res.json();
    }
    async function read() {
      try {
        if (five) {
          const report = await get("readings/" + feed);
          if (report.region !== feed || !report.samples) throw Error();
          if (!stop.signal.aborted) setDetail(report);
        } else {
          const docs = await Promise.all(
            scope.map(async (id) => {
              const report = await get("research/" + idFor(id));
              if (
                report.version !== idFor(id) + "-v1" ||
                !report.latest ||
                !report.board ||
                report.market !== subjects[id === "caiso-5m" ? "caiso" : id]
              )
                throw Error();
              return [id, report] as const;
            }),
          );
          if (!stop.signal.aborted)
            setData((prev) => ({ ...prev, ...Object.fromEntries(docs) }));
        }
        if (!stop.signal.aborted) fail("");
      } catch {
        if (!stop.signal.aborted)
          fail("Could not refresh " + groups[market] + ".");
      }
    }
    void read();
    const id = setInterval(read, 300000);
    return () => {
      stop.abort();
      clearInterval(id);
    };
  }, [scope, five, feed, refresh, market]);
  const available = five
    ? detail?.region === feed
    : scope.every((m) => data[m]);
  const options = Object.keys(labels).filter((k) =>
    !available
      ? k === "total"
      : five
        ? Object.values(detail!.samples).some((v) => v[k] != null)
        : scope.every((m) => Object.hasOwn(data[m].board, k)),
  );
  const series = options.includes(fuel) ? fuel : "total";
  const samples = useMemo(
    () =>
      !available
        ? []
        : five
          ? Object.entries(detail!.samples)
              .filter(([, v]) => v[series] != null)
              .map(([t, v]) => ({ end: +t, values: { actual: v[series] } }))
              .sort((a, b) => a.end - b.end)
          : combine(
              scope.map((m) => hourly(data[m], series, horizon)),
              hours,
            ),
    [available, scope, data, detail, series, horizon, five, hours],
  );
  const rows: Row[] = samples;
  const models = keys.filter(
    (k) => k !== "actual" && rows.some((r) => r.values[k] != null),
  );
  const subset = keys.filter(
    (k) =>
      k === "actual" ||
      (models.includes(k) && (model === "all" || model === k)),
  );
  const visible = subset.filter((k) => !hidden.includes(k));
  const shown = visible.length ? visible : subset;
  const current =
    rows.find((r) => r.end === focus) ??
    rows.findLast((r) => r.issued && r.values.actual != null) ??
    rows.find((r) => r.issued && r.values.timesfm != null) ??
    rows.find((r) => r.issued) ??
    rows.at(-1);
  const anyMatch = rows.some((r) => r.issued && r.values.actual != null);
  const stale =
    available &&
    (five
      ? Date.now() - detail!.through > 1800000
      : scope.some((k) => Date.now() - data[k].latest.issued > 5400000));
  const reset = () => {
    pick(undefined);
    hide([]);
    setModel("all");
  };
  const isCA = market === "caiso" || market === "caiso-5m";
  return (
    <div className="grid models-page">
      <nav>
        <a className="brand" href={gridHref({ region: route })}>
          <img src={mark} alt="" width="32" height="32" />
          Pulsix Grid
        </a>
        <a href={gridHref({ region: route })}>Grid map</a>
        <span aria-current="page">Models</span>
        <button
          className="mdownload"
          disabled={!rows.length}
          onClick={() =>
            save(rows, five ? feed + "-5m" : market, series, shown)
          }
          aria-label="Download CSV"
        >
          <Download />
          <span>Download CSV</span>
        </button>
      </nav>
      <main>
        <div className="mtitle">
          <h1>Forecasts vs actuals</h1>
          <div className="mperiod">
            {[24, 72, 168].map((n) => (
              <button
                key={n}
                disabled={five && n !== 24}
                aria-pressed={five ? n === 24 : hours === n}
                onClick={() => {
                  setHours(n);
                  pick(undefined);
                }}
              >
                {n === 168 ? "7d" : n + "h"}
              </button>
            ))}
          </div>
        </div>
        <div className="mfilters">
          <label>
            Market
            <select
              value={market}
              onChange={(e) => {
                reset();
                setMarket(e.target.value);
                if (five) setHorizon(0);
              }}
            >
              {Object.entries(groups).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Series
            <select
              value={series}
              onChange={(e) => {
                setFuel(e.target.value);
                reset();
              }}
            >
              {options.map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Delivery
            <select
              value={horizon}
              onChange={(e) => {
                setHorizon(+e.target.value);
                reset();
              }}
            >
              <option value={0}>Latest before delivery</option>
              {["First", "Second", "Third"].map((n, i) => (
                <option key={n} value={i + 1}>
                  {n} full hour
                </option>
              ))}
              {canInspect && <option value={-1}>{sampleType}</option>}
            </select>
          </label>
          <label>
            Model
            <select
              disabled={five}
              value={model}
              onChange={(e) => {
                hide([]);
                setModel(e.target.value as Key | "all");
              }}
            >
              <option value="all">
                {five ? "Actuals only" : "Compare all"}
              </option>
              {models.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mnote">
          {market === "national" ? "Only complete seven-market sums. " : null}
          {five
            ? "Five-minute readings · Hourly forecasts appear in the full-hour views. "
            : market === "caiso-5m"
              ? "California ISO · Five-minute generation trial · Hourly forecasts. "
              : market === "texas"
                ? "ERCOT · Five-minute inputs. "
                : market === "national"
                  ? "ERCOT and delayed U.S. EIA-930 data. "
                  : "U.S. EIA-930 · Generation readings can arrive the following day. "}
          {available && !five && !anyMatch
            ? "Awaiting actuals for the forecast hours. "
            : ""}
          {stale && <b>Delayed update. </b>}
          {failure && (
            <span role="alert">
              {failure} {available && "Last report shown."}{" "}
              <button onClick={() => reload((n) => n + 1)}>Retry</button>
            </span>
          )}
        </div>
        {!available && !failure ? (
          <p role="status">Loading observations and forecast history…</p>
        ) : available && !rows.length ? (
          <p>No complete readings in this window.</p>
        ) : (
          current && (
            <>
              <div className="mvisual">
                <section>
                  <div className="mlegend">
                    {subset.map((k) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={shown.includes(k)}
                          disabled={shown.length === 1 && shown[0] === k}
                          style={{ accentColor: colors[k] }}
                          onChange={() =>
                            hide((a) =>
                              a.includes(k)
                                ? a.filter((n) => n !== k)
                                : [...a, k],
                            )
                          }
                        />
                        <i style={{ background: colors[k] }} />
                        {names[k]}
                      </label>
                    ))}
                  </div>
                  <Plot
                    rows={rows}
                    selected={current}
                    show={shown}
                    label={label}
                    onPick={pick}
                    step={five ? 300000 : HOUR}
                  />
                </section>
                <div role="complementary" className="mreadout">
                  <span>{five ? "Interval" : "Hour"} ending · UTC</span>
                  <h2>{label(current.end)}</h2>
                  <table>
                    <thead>
                      <tr>
                        <th>Series</th>
                        <th>MW</th>
                        {!five && <th>Error (MW)</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((k) => (
                        <tr key={k}>
                          <td>
                            <i style={{ background: colors[k] }} />
                            {names[k]}
                          </td>
                          <td>{value(current.values[k])}</td>
                          {!five && (
                            <td>
                              {k === "actual"
                                ? "—"
                                : signed(
                                    current.values[k],
                                    current.values.actual,
                                  )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {current.issued && (
                    <p>
                      {market === "national" ? "Latest issue" : "Issued"}{" "}
                      {label(current.issued)} UTC
                      <br />
                      {market === "national"
                        ? "Earliest input cutoff"
                        : "Input cutoff"}{" "}
                      {label(current.cutoff!)} UTC
                      <br />
                      Delivery hour {current.lead} · Error = forecast − actual
                    </p>
                  )}
                  {!current.issued && !five && (
                    <p>
                      Observed history. No forecast was recorded for this
                      selection.
                    </p>
                  )}
                </div>
              </div>
              <h2>
                {five ? "Five-minute" : "Hourly"} detail <small>MW · UTC</small>
              </h2>
              <div className="mscroll">
                <table>
                  <thead>
                    <tr>
                      <th>
                        <button onClick={() => sort(!ascending)}>
                          {five ? "Interval" : "Hour"} ending{" "}
                          {ascending ? <ArrowUp /> : <ArrowDown />}
                        </button>
                      </th>
                      {shown.map((k) => (
                        <th key={k}>{names[k]}</th>
                      ))}
                      {!five && (
                        <th>Issued{market === "national" ? " through" : ""}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {(ascending ? rows : [...rows].reverse()).map((r) => (
                      <tr
                        key={r.end}
                        data-active={r.end === current.end}
                        onClick={() => pick(r.end)}
                      >
                        <td>
                          <button onClick={() => pick(r.end)}>
                            {label(r.end)}
                          </button>
                        </td>
                        {shown.map((k) => (
                          <td key={k}>{value(r.values[k])}</td>
                        ))}
                        {!five && <td>{r.issued ? label(r.issued) : "—"}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}
        <footer>
          Research use only. Gaps indicate missing reports or hours outside the
          forecast record.{" "}
          {isCA && (five || market === "caiso-5m") && (
            <>
              Source ·{" "}
              <a
                target="_blank"
                rel="noreferrer"
                href="https://www.caiso.com/todays-outlook/supply"
              >
                California ISO, Today’s Outlook
              </a>
              .{" "}
            </>
          )}
          {(market === "national" || market === "texas") && (
            <>
              Source ·{" "}
              <a
                target="_blank"
                rel="noreferrer"
                href="https://www.ercot.com/gridmktinfo/dashboards/fuelmix"
              >
                ERCOT public data
              </a>
              .{" "}
            </>
          )}
          {!five && (
            <a
              target="_blank"
              rel="noreferrer"
              href="https://github.com/Zebrix-Group/pulsix-grid/tree/main/research"
            >
              Model methodology ↗
            </a>
          )}
        </footer>
      </main>
    </div>
  );
}
