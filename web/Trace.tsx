import { useState, useMemo, useEffect } from "react";
import type { Map as MapView, MapMouseEvent } from "maplibre-gl";
import { Waypoints, MapPin, Search, X, ArrowLeft } from "lucide-react";
import { type Grid, type Twin } from "./model.ts";
import { contains, fromDirectory } from "./relations.ts";
import { checkAreas, type Directory, type Shapes } from "./utilityData.ts";
import type { Storms } from "./weather.ts";
import { profiles, region } from "./region.ts";
import { fetchGrid } from "./fetchGrid.ts";
import { TraceMap } from "./TraceMap.tsx";
import {
  nearest,
  traceLines,
  stateAt,
  indexSpans,
  exposure,
  type Site,
} from "./trace.ts";
import "./trace.css";

const base = import.meta.env.BASE_URL;
type Region = keyof typeof profiles;
type Mode = "search" | "pin" | Site | { key: string };
const supported = (state: string) =>
  Object.entries(profiles)
    .filter(([k, p]) =>
      k === "texas"
        ? state === "TX"
        : "states" in p && Object.hasOwn(p.states, state),
    )
    .map(([k]) => k as Region);
const km = (value: number) =>
  value < 1 ? Math.round(value * 1000) + " m" : value.toFixed(1) + " km";
async function json(path: string, signal: AbortSignal) {
  const r = await fetch(base + path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  if (!r.ok) throw Error();
  return r.json();
}
export function TraceButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="trace-launch"
      title="Trace an address or map point"
      onClick={onClick}
    >
      <Waypoints size={16} />
      Trace<span> address</span>
    </button>
  );
}
function SearchAddress({
  choose,
  initial,
}: {
  choose: (m: Mode) => void;
  initial: string;
}) {
  const [value, change] = useState(initial),
    [status, set] = useState(""),
    [matches, save] = useState<Site[]>([]);
  async function lookup() {
    set("Searching…");
    save([]);
    try {
      const r = await fetch(base + "api/address", {
        method: "POST",
        body: JSON.stringify({ address: value.trim() }),
        headers: {
          "Content-Type": "application/json",
          "X-Grid-View": "address-v1",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) {
        set(
          r.status === 400
            ? "Include the street number, city and state."
            : "Lookup unavailable. Try a map pin.",
        );
        return;
      }
      const { matches } = await r.json();
      save(matches);
      set(
        matches.length
          ? "Select an approximate Census match."
          : "No match. Try including a ZIP code or use a pin.",
      );
    } catch {
      set("Lookup unavailable. Try a map pin.");
    }
  }
  return (
    <>
      <p>
        Explore mapped infrastructure and outage exposure near a US street
        address.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void lookup();
        }}
      >
        <label htmlFor="trace-address">Street, city and state or ZIP</label>
        <div className="trace-input">
          <input
            id="trace-address"
            placeholder="301 W 2nd St, Austin, TX"
            autoComplete="off"
            maxLength={180}
            required
            value={value}
            disabled={status === "Searching…"}
            onChange={(e) => {
              change(e.target.value);
              save([]);
              set("");
            }}
          />
          <button
            aria-label="Find address"
            disabled={!value.trim() || status === "Searching…"}
          >
            <Search size={17} />
          </button>
        </div>
        <small>
          Search sends this address through Pulsix Grid to the US Census Bureau.
          Use a pin to keep your location in this tab.
        </small>
      </form>
      {status && <p role="status">{status}</p>}
      {matches.map((m, i) => (
        <button key={i} className="trace-option" onClick={() => choose(m)}>
          {m.label}
        </button>
      ))}
      <button className="trace-option" onClick={() => choose("pin")}>
        <MapPin size={15} />
        Drop a pin on the map
      </button>
    </>
  );
}
const fuelNames: Record<string, string> = {
  NG: "Natural gas",
  WND: "Wind",
  SUN: "Solar",
  WAT: "Hydro",
  NUC: "Nuclear",
  COL: "Coal",
  OIL: "Oil",
  BAT: "Batteries",
  PS: "Pumped storage",
  OTH: "Other",
  OES: "Other storage",
  BIO: "Biomass",
  GEO: "Geothermal",
};
function AreaMix({ area }: { area: string }) {
  const [report, set] = useState<import("./output.ts").Report | null>();
  useEffect(() => {
    const ctl = new AbortController();
    const reload = () =>
      json("api/output", ctl.signal)
        .then(set)
        .catch(() => set(null));
    void reload();
    const timer = setInterval(reload, 900000);
    return () => {
      ctl.abort();
      clearInterval(timer);
    };
  }, []);
  const mix = report?.areas?.[area];
  if (!mix || !report || report.error)
    return (
      <small>
        {report === undefined
          ? "Checking area generation…"
          : "Area generation unavailable."}
      </small>
    );
  const i = report.hours.findLastIndex(
    (t, i) =>
      t <= Date.now() &&
      Object.values(mix).some((values) => (values[i] ?? 0) > 0),
  );
  if (i < 0) return <small>No reported area output.</small>;
  const rows = Object.entries(mix)
    .map(([k, v]) => ({ name: fuelNames[k] ?? k, mw: v[i] ?? 0 }))
    .filter((row) => row.mw > 0)
    .sort((a, b) => b.mw - a.mw);
  const sum = rows.reduce((v, row) => v + row.mw, 0);
  return (
    <>
      <h4>{area} · Area generation</h4>
      <small>
        EIA hourly report ending {new Date(report.hours[i]).toLocaleString()} ·
        Share of reported positive output in the plant’s balancing area.
      </small>
      {rows.map((r) => (
        <div className="trace-mix" key={r.name}>
          <span>{r.name}</span>
          <meter min={0} max={sum} value={r.mw} aria-label={r.name} />
          <b>{((100 * r.mw) / sum).toFixed(1)}%</b>
        </div>
      ))}
    </>
  );
}
function Report({
  site,
  map,
  grid,
  raised,
  zone,
}: {
  site: Site;
  map: MapView;
  grid: Grid;
  raised: boolean;
  zone: Region | "national";
}) {
  const [stationIndex, pick] = useState(0),
    [branch, select] = useState(0);
  const [feed, setFeed] = useState<Storms>(),
    [now, tick] = useState(Date.now);
  const [directory, load] = useState<Directory>(),
    [areas, save] = useState<Shapes | null>(),
    [fuels, setFuels] = useState<
      Record<string, [string, Record<string, number>]>
    >({});
  const state = site.state.toLowerCase();
  const stations = useMemo(
    () => nearest(site.xy, grid.layers.stations ?? [], 25).slice(0, 5),
    [grid, site],
  );
  const station = stations[stationIndex];
  const index = useMemo(
    () => indexSpans(zone === "national" ? [] : grid.layers.lines),
    [grid, zone],
  );
  const routes = useMemo(
    () => (station ? traceLines(station.asset, index, grid.layers.plants) : []),
    [station, index, grid],
  );
  const route = routes[branch];
  const nearby = useMemo(
    () => nearest(site.xy, grid.layers.plants, 50).slice(0, 3),
    [grid, site],
  );
  useEffect(() => {
    const ctl = new AbortController();
    const get = (path: string) => json(path, ctl.signal);
    get("data/utilities.json")
      .then(async (d: Directory) => {
        load(d);
        if (!/^[a-z]{2}$/.test(state)) throw Error();
        const doc = await get("data/utility-areas-" + state + ".json");
        save(checkAreas(d, state, doc));
      })
      .catch(() => save(null));
    if (zone === "national")
      get("data/plant-fuels.json")
        .then((f) => setFuels(f.plants))
        .catch(() => {});
    async function update() {
      try {
        setFeed(
          await get(
            "api/weather/" + (zone === "texas" ? "" : zone + "/") + "storms",
          ),
        );
      } catch {
        setFeed(undefined);
      }
      tick(Date.now());
    }
    void update();
    const timer = setInterval(update, 120000),
      clock = setInterval(() => tick(Date.now()), 30000);
    return () => {
      ctl.abort();
      clearInterval(timer);
      clearInterval(clock);
    };
  }, [state, zone]);
  const matching = useMemo(
    () =>
      areas && directory
        ? Object.entries(areas)
            .filter(([, shape]) => contains(shape, site.xy))
            .map(([k]) => directory.profiles[k])
            .sort((a, b) => Number(!!a.archiveName) - Number(!!b.archiveName))
        : [],
    [areas, directory, site],
  );
  const reports = useMemo(
    () => directory && fromDirectory(directory),
    [directory],
  );
  const risk = useMemo(
    () => exposure(feed, now, site.xy, station?.asset, route),
    [feed, now, site, station, route],
  );
  return (
    <>
      <TraceMap
        site={site}
        map={map}
        station={station}
        route={route}
        raised={raised}
      />
      <div className="trace-warning">
        Candidate path · Feeder and power flow unknown
      </div>
      <div className="trace-legend">
        <span>Mapped line</span>
        <span>Unverified gap</span>
      </div>
      <h4>1 · Site</h4>
      <strong>{site.label}</strong>
      <h4>2 · Substation candidates</h4>
      {station ? (
        <>
          <select
            aria-label="Candidate substation"
            value={stationIndex}
            onChange={(e) => {
              pick(Number(e.target.value));
              select(0);
            }}
          >
            {stations.map(({ asset, km: d }, i) => (
              <option key={i} value={i}>
                {km(d)} · {asset.properties!.name || asset.properties!.ref}
              </option>
            ))}
          </select>
          <small>
            {station.asset.properties!.kv
              ? station.asset.properties!.kv + " kV · "
              : ""}
            No service record links this site to the station.
          </small>
          <h4>Transmission path</h4>
          {route ? (
            <>
              <select
                aria-label="Candidate line path"
                value={branch}
                onChange={(e) => select(Number(e.target.value))}
              >
                {routes.map((r, i) => (
                  <option key={i} value={i}>
                    {i + 1} ·{" "}
                    {r.lines[0].properties!.name || r.lines[0].properties!.ref}
                    {r.plant ? " · " + r.plant.asset.properties!.name : ""}
                  </option>
                ))}
              </select>
              <small>
                {km(route.gap)} station gap · {route.lines.length} mapped span
                {route.lines.length === 1 ? "" : "s"} ·{" "}
                {route.lines[0].properties!.kv
                  ? route.lines[0].properties!.kv + " kV"
                  : "Voltage unknown"}
              </small>
              <details>
                <summary>Inspect mapped spans</summary>
                <small>
                  OSM endpoints within 350 m of a station seed the search.
                  Follow up to ten spans sharing coordinates and nominal
                  voltage. Plant matches are within 1 km of a span end.
                </small>
                {route.lines.map((f) => (
                  <p key={f.properties!.ref}>
                    {f.properties!.name || "Transmission line"} ·{" "}
                    {f.properties!.ref} {f.properties!.operator || ""}
                  </p>
                ))}
              </details>
            </>
          ) : (
            <p>No mapped line endpoint within 350 m. The trace stops here.</p>
          )}
        </>
      ) : (
        <p>
          {zone === "national"
            ? "Regional line and station coverage is unavailable here."
            : "No substation mapped within 25 km."}
        </p>
      )}
      <h4>
        {route?.plant ? "3 · Plant near line end" : "Nearby generation sites"}
      </h4>
      {!route?.plant && (
        <small>
          No plant matched to a path end. Showing sites within 50 km separately.
        </small>
      )}
      {(route?.plant ? [route.plant] : nearby).map(({ asset, km: d }) => {
        const p = asset.properties!,
          report = reports?.reports[p.ref],
          owner = report && reports?.profiles[report[0]];
        return (
          <div className="trace-plant" key={p.ref}>
            <strong>{p.name}</strong>
            <small>
              {km(d)} from {route?.plant ? "line end" : "site"} · {p.mw ?? "—"}{" "}
              MW nameplate
            </small>
            <div>
              {p.technology?.join(" · ") ||
                Object.keys(fuels[p.ref]?.[1] ?? {})
                  .map((k) => fuelNames[k] ?? k)
                  .join(" · ") ||
                "Fuel unavailable"}
            </div>
            {owner && <small>EIA connected system · {owner[0]}</small>}
          </div>
        );
      })}
      <small>
        Plant proximity and system ownership cannot establish a building’s
        generation source.
      </small>
      {(route?.plant ?? nearby[0])?.asset.properties?.area && (
        <AreaMix area={(route?.plant ?? nearby[0]).asset.properties!.area} />
      )}
      <h4>Outage exposure</h4>
      {!risk ? (
        <p>Current storm exposure unknown.</p>
      ) : (
        <>
          {risk.hits.length ? (
            risk.hits.map((hit) => (
              <p key={hit.id} className="trace-warning">
                {hit.event} · {hit.parts.join(", ")}
              </p>
            ))
          ) : (
            <p>No mapped active storm alert intersects this selection.</p>
          )}
          <small>
            NWS · Checked {new Date(risk.checked).toLocaleTimeString()} ·{" "}
            {risk.unmapped} alerts without outlines
          </small>
        </>
      )}
      <small>
        Storm overlap does not confirm an outage. No live feeder status.
      </small>
      <h4>Utility reliability · EIA 2025</h4>
      <small>
        Territory overlaps only. Annual averages per customer include major
        events.
      </small>
      {matching.map((p) => (
        <div className="trace-plant" key={p.id}>
          <strong>{p.name}</strong>
          <small>
            {p.archiveName ? "Historical estimate" : "Published outline"}
          </small>
          {p.reliability.length ? (
            p.reliability.map(([standard, d, f]) => (
              <div key={standard}>
                {standard} · {d ?? "—"} min · {f ?? "—"} interruptions
              </div>
            ))
          ) : (
            <small>No interruption history reported.</small>
          )}
        </div>
      ))}
      {!matching.length && (
        <p>
          {areas === null
            ? "Outlines unavailable."
            : areas
              ? "No matching outline."
              : "Checking coverage…"}
        </p>
      )}
    </>
  );
}

export function useTrace(
  map: MapView | undefined,
  grid: Grid | undefined,
  raised: boolean,
  twin?: Twin,
) {
  const [mode, set] = useState<Mode | undefined>(() =>
    new URLSearchParams(location.search).get("trace") === "1"
      ? "search"
      : undefined,
  );
  const [initial, seed] = useState("");
  const linked = typeof mode === "object" && "key" in mode;
  const site = useMemo(() => {
    if (!grid || typeof mode !== "object") return;
    if ("key" in mode)
      return twin?.key === mode.key
        ? {
            xy: twin.origin,
            label: twin.name,
            state: stateAt(grid.layers, twin.origin),
          }
        : undefined;
    return mode;
  }, [mode, twin, grid]);
  useEffect(() => {
    if (linked && !site) set(undefined);
    if (mode !== "pin" || !map || !grid) return;
    const handle = (event: MapMouseEvent) => {
      const xy = event.lngLat.wrap().toArray();
      set({ label: "Map pin", xy, state: stateAt(grid.layers, xy) });
    };
    map.getCanvas().style.cursor = "crosshair";
    map.on("click", handle);
    return () => {
      map.off("click", handle);
      map.getCanvas().style.cursor = "";
    };
  }, [mode, linked, site, map, grid]);
  function start(value = "") {
    seed(value);
    set("search");
  }
  return {
    start,
    button: <TraceButton onClick={() => (mode ? set(undefined) : start())} />,
    twinButton: twin && (
      <button className="trace-option" onClick={() => set({ key: twin.key })}>
        <Waypoints size={16} />
        Trace upstream grid
      </button>
    ),
    panel: mode && (!linked || site) && (
      <section className="trace-box panel" aria-label="Upstream grid trace">
        <div className="trace-head">
          {site || mode === "pin" ? (
            <button onClick={() => start()} aria-label="New trace">
              <ArrowLeft size={17} />
            </button>
          ) : (
            <Waypoints size={18} />
          )}
          Upstream trace
          <button aria-label="Close trace" onClick={() => set(undefined)}>
            <X size={19} />
          </button>
        </div>
        {!map || !grid ? (
          <p>Loading map…</p>
        ) : mode === "search" ? (
          <SearchAddress choose={set} initial={initial} />
        ) : mode === "pin" ? (
          <p>Click the map to choose a location. No address is sent.</p>
        ) : (
          site && (
            <Coverage
              key={site.xy.join(",")}
              site={site}
              map={map}
              grid={grid}
              raised={raised}
            />
          )
        )}
      </section>
    ),
  };
}
function Coverage({
  site,
  map,
  grid,
  raised,
}: {
  site: Site;
  map: MapView;
  grid: Grid;
  raised: boolean;
}) {
  const choices = supported(site.state);
  const [zone, change] = useState<Region | "national">(
    region === "national" ? (choices[0] ?? "national") : region,
  );
  const [loaded, save] = useState<{ zone: string; grid?: Grid }>();
  useEffect(() => {
    if (zone === region || zone === "national") return;
    let live = true;
    fetchGrid(zone)
      .then((grid) => {
        if (live) save({ zone, grid });
      })
      .catch(() => {
        if (live) save({ zone });
      });
    return () => {
      live = false;
    };
  }, [zone]);
  if (region !== "national" && site.state && !choices.includes(region))
    return (
      <p>
        Outside this map.{" "}
        <a href={base + "?region=national&trace=1&view=3d"}>
          Search the national map
        </a>{" "}
        to check another state.
      </p>
    );
  const data =
    zone === region ? grid : loaded?.zone === zone ? loaded.grid : undefined;
  return (
    <>
      {region === "national" && choices.length > 0 && (
        <>
          <label>
            Regional dataset
            <select
              value={zone}
              onChange={(e) => change(e.target.value as Region)}
            >
              {choices.map((z) => (
                <option key={z} value={z}>
                  {profiles[z].name}
                </option>
              ))}
            </select>
          </label>
          <small>Map coverage only. A state can span multiple grids.</small>
        </>
      )}
      {data ? (
        <Report
          key={zone}
          site={site}
          map={map}
          grid={data}
          raised={raised}
          zone={zone}
        />
      ) : (
        <p>
          {loaded?.zone === zone
            ? "Regional map unavailable."
            : "Loading regional infrastructure…"}
        </p>
      )}
    </>
  );
}
