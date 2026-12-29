import { gridHref } from "./region.ts";
import { useEffect, useState } from "react";
import {
  austinEstimate,
  tiers,
  riders,
  delivery,
  evidence,
  offers,
  rateNotes,
} from "./utilityEvidence.ts";

type Plan = {
  id: string;
  name: string;
  provider: string;
  start: string;
  fixed: number | null;
  base: number | null;
  periods?: [number | null, number][][] | null;
  sector: string | null;
  service: string | null;
};
type Filing = {
  archive?: [number, string, string, string, number | null][];
  respondent: string;
  code: string;
  stations: string[];
  lines: [string, string, number][];
};
const cash = (v: number) => "$" + v.toFixed(2);
function useSupplement<T>(name: "rates" | "wires", id: number) {
  const [doc, set] = useState<{ asOf: string; byId: Record<string, T> }>(),
    [failed, fail] = useState(false),
    [attempt, again] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    fail(false);
    fetch(import.meta.env.BASE_URL + "data/utility-" + name + ".json", {
      signal: ctl.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const d = await response.json();
        if (!d.byId || !d.asOf) throw Error();
        if (!ctl.signal.aborted) set(d);
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [name, attempt]);
  return {
    rows: doc?.byId[id],
    date: doc?.asOf,
    status: failed ? (
      <button onClick={() => again(attempt + 1)}>Unavailable · Retry</button>
    ) : !doc ? (
      <p>Loading records…</p>
    ) : null,
  };
}

function AustinBill() {
  const [kwh, set] = useState("1000");
  const usage = Number(kwh);
  const valid =
    kwh !== "" && Number.isFinite(usage) && usage >= 0 && usage <= 100000;
  return (
    <div className="ud-row">
      <h3>Inside Austin · residential</h3>
      <p>
        December 2026 snapshot · $17.35 per month plus tiered energy and
        adjustments.
      </p>
      {tiers.map(([end, rate], i) => (
        <div key={i} className="ud-metric">
          {["First 300", "Next 600", "Next 1,100", "Above 2,000"][i]} kWh
          <strong>{rate.toFixed(3)}¢ / kWh</strong>
        </div>
      ))}
      <details>
        <summary>Supply and other adjustments</summary>
        {riders.map(([name, rate]) => (
          <div className="ud-metric" key={name}>
            {name}
            <strong>{rate.toFixed(3)}¢ / kWh</strong>
          </div>
        ))}
      </details>
      <label className="ud-metric">
        Monthly kWh
        <input
          type="number"
          min="0"
          max="100000"
          value={kwh}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div className="ud-metric">
        Estimated charges{" "}
        <strong aria-live="polite">
          {valid ? cash(austinEstimate(usage)) : "Check usage"}
        </strong>
      </div>
      <p>
        Standard inside-city service only. Excludes taxes, credits, solar and
        special plans.
      </p>
      <a
        href="https://austinenergy.com/rates/residential-rates"
        target="_blank"
        rel="noreferrer"
      >
        Austin Energy schedule ↗
      </a>
    </div>
  );
}

function LocalRate({ code }: { code: string }) {
  const note = rateNotes[code];
  if (note)
    return (
      <div className="ud-row">
        <h3>{note[0]}</h3>
        <p>{note[1]}</p>
        <p>
          December 2026 snapshot · Selected charges only. Check fees,
          adjustments and tax.
        </p>
        <a href={note[2]} target="_blank" rel="noreferrer">
          Provider rate schedule ↗
        </a>
      </div>
    );
  if (code === "1015-TX") return <AustinBill />;
  if (code === "5078-TX")
    return (
      <div className="ud-row">
        <h3>CoServ · standard residential</h3>
        <p>
          December 2026 · 11.48¢ per kWh. Monthly customer charges are separate.
        </p>
        <a
          href="https://www.coserv.com/what-to-expect-on-your-december-2026-bill/"
          target="_blank"
          rel="noreferrer"
        >
          CoServ billing notice ↗
        </a>
      </div>
    );
  const d = delivery[code];
  if (!d) return null;
  return (
    <div className="ud-row">
      <h3>Residential delivery · Dec 1, 2026</h3>
      <p>One customer and meter. Purchase of electricity is separate.</p>
      <div className="ud-metric">
        Monthly customer charge<strong>{cash(d.customer)}</strong>
      </div>
      <div className="ud-metric">
        Monthly meter charge<strong>{cash(d.meter)}</strong>
      </div>
      <div className="ud-metric">
        Delivery per kWh<strong>{d.energy}¢</strong>
      </div>
      <div className="ud-bills">
        {d.bills.map((price, i) => (
          <div key={i}>
            {[500, 1000, 2000][i].toLocaleString("en-US")} kWh
            <b>{cash(price)}</b>
          </div>
        ))}
      </div>
      <p>Published examples. The displayed unit rate may be rounded.</p>
      <a
        href={
          "https://ftp.puc.texas.gov/public/puct-info/industry/electric/rates/tdr/tdu/" +
          d.report +
          "_Rate_Report.pdf"
        }
        target="_blank"
        rel="noreferrer"
      >
        PUCT monthly report · updates monthly ↗
      </a>
    </div>
  );
}

export function Tariffs({ code, id }: { code: string; id: number }) {
  const { rows, date, status } = useSupplement<Plan[]>("rates", id);
  const [sector, pick] = useState("");
  const plans = rows?.filter((r) => !sector || r.sector === sector) ?? [];
  return (
    <>
      <LocalRate code={code} />
      {status ??
        (rows ? (
          <details className="ud-catalog">
            <summary>Schedule archive · {rows.length} records</summary>
            <p>
              Effective dates from OpenEI as of {date}. Records cover this EIA
              ID across states, including third-party and legacy offers. Confirm
              availability, riders and eligibility with the provider.
            </p>
            <select
              aria-label="Schedule sector"
              value={sector}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">All sectors</option>
              {[...new Set(rows.map((r) => r.sector))].map((s) =>
                s ? <option key={s}>{s}</option> : null,
              )}
            </select>
            <div className="ud-scroll">
              {plans.map((r) => (
                <div className="ud-row" key={r.id}>
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={"https://apps.openei.org/USURDB/rate/view/" + r.id}
                  >
                    {r.name} ↗
                  </a>
                  <p>
                    {[r.provider, r.sector, r.service, r.start]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {r.fixed != null && (
                    <div className="ud-metric">
                      First meter per month<strong>{cash(r.fixed)}</strong>
                    </div>
                  )}
                  {r.periods && (
                    <details>
                      <summary>
                        Energy tiers · {r.periods.length}{" "}
                        {r.periods.length === 1 ? "period" : "periods"}
                      </summary>
                      {r.periods.map((tiers, i) => (
                        <p key={i}>
                          Period {i + 1} ·{" "}
                          {tiers
                            .map(
                              ([ceiling, price], j) =>
                                (ceiling == null
                                  ? j
                                    ? "Above prior tier"
                                    : "All usage"
                                  : "Through " + ceiling + " kWh") +
                                " · " +
                                +(price * 100).toFixed(5) +
                                "¢/kWh",
                            )
                            .join(" / ")}
                        </p>
                      ))}
                      <p>
                        Base energy components in source order. Open the
                        schedule for the time windows, seasons, adjustments and
                        demand charges.
                      </p>
                    </details>
                  )}
                  {r.base != null && (
                    <div className="ud-metric">
                      Base energy only
                      <strong>{+(r.base * 100).toFixed(5)}¢ / kWh</strong>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <p>
              Open the schedule for tiers, time periods, demand charges and
              adjustments. Adapted from the{" "}
              <a href="https://data.openei.org/submissions/5">
                Utility Rate Database
              </a>{" "}
              ·{" "}
              <a href="https://creativecommons.org/licenses/by/4.0/">
                CC BY 4.0
              </a>
              .
            </p>
          </details>
        ) : (
          <p>No matching dated OpenEI schedules in this snapshot.</p>
        ))}
      <h3>2025 reported averages</h3>
    </>
  );
}

export function Offers({ code }: { code: string }) {
  return (
    <>
      {offers[code]?.map(([name, terms, url]) => (
        <div className="ud-row" key={name}>
          <a target="_blank" rel="noreferrer" href={url}>
            {name} ↗
          </a>
          <p>{terms}</p>
        </div>
      ))}
    </>
  );
}

export function Wires({ code, id }: { code: string; id: number }) {
  const { rows, date, status } = useSupplement<Filing>("wires", id);
  const [search, set] = useState(""),
    [type, change] = useState("lines");
  const [ownerQuery, setOwnerQuery] = useState("");
  const list = rows?.lines
    ? type === "lines"
      ? rows.lines.map(([a, b, v]) => a + " → " + b + " · " + v + " kV")
      : rows.stations
    : [];
  const matches = list.filter((t) =>
    t.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const links = evidence.filter((e) => e.utility === code);
  return (
    <section className="ud-wires">
      <h2>Transmission lines & substations</h2>
      {rows?.archive && (
        <details className="ud-catalog">
          <summary>
            Historical line owners ·{" "}
            {rows.archive.length.toLocaleString("en-US")} rows
          </summary>
          <p>
            <a
              target="_blank"
              rel="noreferrer"
              href="https://www.arcgis.com/home/item.html?id=8f4b292f634b4ca496e29d2ff75bebe3"
            >
              2018 HIFLD transmission archive ↗
            </a>{" "}
            · Owner labels across states. Endpoints do not establish station
            ownership. Verify present ownership with the utility.
          </p>
          <input
            type="search"
            aria-label="Search historical line owners"
            placeholder="Owner or endpoint"
            value={ownerQuery}
            onChange={(e) => setOwnerQuery(e.target.value)}
          />
          <div className="ud-scroll">
            {rows.archive
              .filter((row) =>
                row
                  .join(" ")
                  .toLowerCase()
                  .includes(ownerQuery.trim().toLowerCase()),
              )
              .map(([fid, owner, a, b, kv]) => (
                <div className="ud-row" key={fid}>
                  <strong>{owner}</strong>
                  {a || "Unlisted"} → {b || "Unlisted"}
                  {kv != null && " · " + kv + " kV"} · FID {fid}
                </div>
              ))}
          </div>
        </details>
      )}
      {links.length > 0 && (
        <>
          <p>
            Ownership as documented in the linked filings. Later changes and
            individual segment rights need separate confirmation.
          </p>
          {links.map((e) => (
            <div className="ud-metric" key={e.name}>
              <strong>
                {e.name} · {e.kind} {e.voltage && e.voltage + " kV"}
              </strong>
              <span>{e.owner}</span>
              {e.refs.length > 0 && (
                <a
                  href={gridHref({
                    region: e.region ?? "texas",
                    filing: e.refs[0],
                  })}
                >
                  Locate on grid ↗
                </a>
              )}
              <a target="_blank" rel="noreferrer" href={e.source}>
                {e.reference} ↗
              </a>
            </div>
          ))}
        </>
      )}
      {status ??
        (rows?.lines ? (
          <>
            <p>
              2025 FERC Form 1 · {rows.respondent} · {rows.code}. Includes
              filings across states. A row may represent shared equipment, a
              lease or one component of a facility. Reporting alone does not
              prove ownership.
            </p>
            <div className="ud-tabs">
              {[
                ["lines", "Line rows"],
                ["stations", "Substation rows"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={type === key}
                  onClick={() => {
                    change(key);
                    set("");
                  }}
                >
                  {label} ·{" "}
                  {(key === "lines"
                    ? rows.lines
                    : rows.stations
                  ).length.toLocaleString("en-US")}
                </button>
              ))}
            </div>
            <input
              type="search"
              aria-label="Search utility infrastructure"
              placeholder="Filter by reported name or endpoint"
              value={search}
              onChange={(e) => set(e.target.value)}
            />
            <div className="ud-scroll">
              {matches.length ? (
                matches.map((s, i) => <div key={i}>{s}</div>)
              ) : (
                <p>No matching rows</p>
              )}
            </div>
            <p>
              Schedules 422 and 426 via{" "}
              <a href="https://docs.catalyst.coop/pudl/en/v2026.10.0/data_dictionaries/pudl_db.html">
                Catalyst Cooperative PUDL
              </a>{" "}
              · retrieved {date}
            </p>
          </>
        ) : (
          <p>No matched FERC inventory in this release.</p>
        ))}
    </section>
  );
}
