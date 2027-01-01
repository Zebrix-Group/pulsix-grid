import { useEffect, useState } from "react";
import { ct } from "./model.ts";
import { market, region } from "./region.ts";
import {
  selection,
  delayed,
  quote,
  reserveLabel,
  type Snapshot,
} from "./direct.ts";
import "./direct.css";

const sources: Record<string, string> = {
  pjm: "https://dataminer2.pjm.com/",
  isone: "https://www.iso-ne.com/isoexpress/web/reports/pricing",
  caiso: "https://oasis.caiso.com/",
  nyiso: "https://www.nyiso.com/energy-market-operational-data",
};
function Operator({ data }: { data: Snapshot }) {
  const [location, pick] = useState("");
  const [area, choose] = useState("");
  const { rt, da, reserves, access } = data;
  const { place, locations, areas, linked, zone, rows, real, ahead } =
    selection(data, location, area);
  if (access === "restricted" || access === "credentials")
    return (
      <p>
        {access === "restricted"
          ? `Direct ${market} prices and reserves are pending permission for public display. Hourly EIA reports remain available below.`
          : "Data Miner requires an active API subscription. Run python pjm_viewer.py locally with your subscription key."}
      </p>
    );
  const problems = new Map<string, string[]>();
  const pjm = region === "pjm" && access === "account";
  const ne = region === "isone" && access === "account";
  if (pjm || ne) {
    for (const [label, report] of [
      ["Real-time", rt],
      ["Day-ahead", da],
      ["Reserves", reserves],
    ] as const) {
      if (report.issue)
        problems.set(report.issue, [
          ...(problems.get(report.issue) ?? []),
          label,
        ]);
    }
  }
  const archive = access === "archive";
  const ca = region === "caiso";
  const now = Date.now();
  return (
    <>
      {pjm && <small>PJM Data Miner · Internal use only</small>}
      {ne && (
        <small>
          {data.loginRejected
            ? "ISO Express · Sign-in paused"
            : "ISO Express · Private viewer · Preliminary"}
        </small>
      )}
      {Array.from(problems, ([issue, labels]) => (
        <small className="late" role="status" key={issue}>
          {labels.join(", ")} · {issue}
        </small>
      ))}
      <div className="feed">
        <strong>{linked ? "Zonal LBMP" : "Energy LMP"} · $/MWh</strong>
        <small className={archive || delayed(rt, now, 15) ? "late" : ""}>
          {archive
            ? "4 h archive"
            : !rt.end
              ? "No RT"
              : delayed(rt, now, 15)
                ? "Delayed"
                : "5 min RT"}
        </small>
      </div>
      {locations.length > 0 && (
        <select
          aria-label="Pricing location"
          value={place}
          onChange={(e) => pick(e.target.value)}
        >
          {locations.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
      <div className="quotes">
        {(
          [
            [
              archive ? "Archived RT" : pjm ? "Unverified RT" : "Real-time",
              real,
              rt,
            ],
            ["Day-ahead", ahead, da],
          ] as const
        ).map(([label, value, report]) => (
          <div key={label}>
            <small>{label}</small>
            <b>{quote(value)}</b>
            <small>
              {value != null
                ? ct(report.end ?? undefined, true)
                : "Unavailable"}
            </small>
          </div>
        ))}
      </div>
      {(rt.error && rt.end) || (da.error && da.end) ? (
        <small className="late">Price refresh failed · last report shown</small>
      ) : null}
      {archive ? (
        <p>
          Completed four-hour blocks only. Current prices and reserves require
          local ISO-NE Web Services access. Run{" "}
          <code>python isone_viewer.py</code> locally.
        </p>
      ) : (
        <>
          <div className="feed">
            <strong>{pjm ? "Dispatched reserves" : "Reserves"}</strong>
            <small
              className={delayed(reserves, now, ca ? 30 : 15) ? "late" : ""}
            >
              {!reserves.end
                ? "Unavailable"
                : delayed(reserves, now, ca ? 30 : 15)
                  ? "Delayed"
                  : ca
                    ? "15 min"
                    : "5 min"}
            </small>
          </div>
          {!linked && areas.length > 1 && (
            <select
              aria-label="Reserve area"
              value={zone}
              onChange={(e) => choose(e.target.value)}
            >
              {areas.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )}
          {rows.length ? (
            <>
              <small>
                {zone} · {ct(reserves.end ?? undefined, true)}
              </small>
              {rows.map((r) => (
                <div className="product" key={r.product}>
                  <span>
                    {reserveLabel(region, r.product)}
                    {pjm && r.shortagePricing === true && (
                      <small className="late">Shortage pricing</small>
                    )}
                  </span>
                  <div>
                    {r.price != null && <b>{quote(r.price)} $/MWh</b>}
                    {r.mw != null && <b>{quote(r.mw)} MW</b>}
                    {r.required != null && (
                      <small>{quote(r.required)} MW required</small>
                    )}
                  </div>
                </div>
              ))}
              {pjm && (
                <small>
                  Preliminary dispatch. Areas can overlap. Shortage pricing does
                  not indicate a power outage.
                </small>
              )}
              {ne && (
                <small>
                  Clearing prices and designated MW. Reserve areas can overlap.
                  Select a reserve area separately from the pricing location.
                </small>
              )}
              {ca && (
                <small>
                  Signed market results can be negative. They do not measure
                  available headroom.
                </small>
              )}
            </>
          ) : (
            <small>No reserve report for this area.</small>
          )}
        </>
      )}
      <small>Interval ends · checked {ct(data.checked, true)}</small>
    </>
  );
}

export function DirectMarket() {
  const [data, set] = useState<Snapshot>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const r = await fetch(
          import.meta.env.BASE_URL + "api/direct/" + region,
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(22000),
            ]),
          },
        );
        if (!r.ok) throw Error();
        const d = await r.json();
        if (
          d?.market !== region ||
          !d.rt ||
          !d.da ||
          !d.reserves ||
          !Array.isArray(d.reserves.values ?? [])
        )
          throw Error();
        if (!controller.signal.aborted) {
          set(d);
          fail(false);
        }
      } catch {
        if (!controller.signal.aborted) fail(true);
      }
    }
    void load();
    const timer = setInterval(load, 300000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);
  return (
    <section className="operator" aria-label={market + " operator reports"}>
      {failed && (
        <small className="late" role="status">
          Operator refresh failed.{" "}
          {data ? "Last report shown." : "Retrying in five minutes."}
        </small>
      )}
      {data ? (
        <Operator data={data} />
      ) : (
        !failed && (
          <small role="status">Checking {market} market reports…</small>
        )
      )}
      <a href={sources[region]} target="_blank" rel="noreferrer">
        {region === "caiso" ? "California ISO OASIS" : market + " market data"}{" "}
        ↗
      </a>
    </section>
  );
}
