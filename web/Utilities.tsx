import { useCallback, useState, useEffect, useMemo, useRef } from "react";
import type { Map as MapView, MapMouseEvent } from "maplibre-gl";
import { Building2, ArrowUpRight, ArrowLeft, ChevronDown } from "lucide-react";
import { gridHref, localStates, market as operator, region } from "./region.ts";
import {
  searchUtilities,
  checkAreas,
  publishedAreas,
  type Shapes,
  reportingAreas,
  programs,
  areaSources,
  archiveSource,
  territorySource,
  sourcesFor,
  inSource,
  areaNote,
  areaMode,
  areaStates,
  hasArea,
  aliases,
  type Directory,
  type Profile,
} from "./utilityData.ts";
import "./utilities.css";
import { Offers, Tariffs, Wires } from "./UtilityRecords.tsx";
import { offers, serviceMaps, stateMaps } from "./utilityEvidence.ts";
function resources(p: Profile): string[][] {
  const links: string[][] = [];
  if (p.state === "NY")
    links.push([
      "NYSERDA · Monthly county energy use",
      "https://data.ny.gov/Energy-Environment/Utility-Energy-Registry-Monthly-County-Energy-Use-/46pe-aat9",
    ]);
  if (p.state === "CA")
    links.push([
      "California MIDAS · Time-varying rates and alerts",
      "https://www.energy.ca.gov/proceedings/market-informed-demand-automation-server-midas",
    ]);
  if (p.id === 1738)
    links.push([
      "BPA · Five-minute balancing area load and generation",
      "https://transmission.bpa.gov/business/operations/wind/baltwg3.aspx",
    ]);
  if (p.id === 4110)
    links.push([
      "ComEd · Hourly Pricing API",
      "https://hourlypricing.comed.com/hp-api/",
    ]);
  if (p.id === 4226)
    links.push([
      "Con Edison · Hosting capacity",
      "https://www.coned.com/en/business-partners/hosting-capacity",
    ]);
  if (p.id === 14328)
    links.push([
      "PG&E · Grid Resource Integration Portal",
      "https://www.pge.com/en/about/doing-business-with-pge/interconnections/distributed-resource-planning-data-and-maps.html",
    ]);
  return links;
}
function AreaCredits({ mode }: { mode: string }) {
  const tags = sourcesFor(mode).map(({ url, name }) => (
    <div key={url}>
      <a href={url} target="_blank" rel="noreferrer">
        {name} ↗
      </a>
    </div>
  ));
  return (
    <details className="utility-credits">
      <summary>Boundary sources & limitations</summary>
      {tags}
      <a href={archiveSource.url} target="_blank" rel="noreferrer">
        {archiveSource.name} ↗
      </a>
      <span>
        Archived polygons are historical estimates. The 2022 records predate
        some mergers and may use Census place boundaries. Agency and utility
        maps take priority.
      </span>
      <span>
        Adapted for display. Downloaded Dec 28, 2026. Source dates vary. Verify
        service with the utility. Boundaries are approximate and carry no
        warranty.{" "}
        {["us", "ut"].includes(mode) && (
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            Utah license ↗
          </a>
        )}
      </span>
    </details>
  );
}

const params = new URLSearchParams(location.search);
const format = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
function useDirectory(enabled: boolean) {
  const [data, set] = useState<Directory>(),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (!enabled || data) return;
    const ctl = new AbortController();
    fail(false);
    fetch(import.meta.env.BASE_URL + "data/utilities.json", {
      signal: ctl.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d: Directory = await r.json();
        if (d.year !== 2025 || !d.profiles || !d.counties) throw Error();
        if (!ctl.signal.aborted) set(d);
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [enabled, data, attempt]);
  return {
    data,
    status: failed ? (
      <button onClick={() => retry(attempt + 1)}>
        Directory unavailable · Retry
      </button>
    ) : (
      <small>Loading utilities…</small>
    ),
  };
}
function useAreaFile(data: Directory | undefined, file?: string) {
  const [saved, save] = useState<{ file: string; shapes: Shapes }>();
  const [failed, fail] = useState(false);
  const [retry, again] = useState(0);
  useEffect(() => {
    if (!data || !file || saved?.file === file) return;
    fail(false);
    const ctl = new AbortController();
    fetch(import.meta.env.BASE_URL + "data/utility-areas-" + file + ".json", {
      signal: ctl.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const shapes = checkAreas(data, file, await response.json());
        if (!ctl.signal.aborted) save({ file, shapes });
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [data, file, retry, saved]);
  return {
    shapes: saved?.file === file ? saved?.shapes : undefined,
    status: failed ? (
      <button onClick={() => again(retry + 1)}>
        Boundary file unavailable · Retry
      </button>
    ) : (
      <small>Loading service boundaries…</small>
    ),
  };
}

function profile(data: Directory | undefined, key: string) {
  return data && Object.hasOwn(data.profiles, key)
    ? data.profiles[key]
    : undefined;
}
const here = { states: localStates, market: operator };
export function useUtilities(
  map: MapView | undefined,
  expand: () => void,
  collapse: () => void,
  raised = false,
  relationships?: (
    id: string,
    p: Profile,
    shape?: Profile["territory"],
  ) => React.ReactNode,
) {
  const initial = params.get("utilities") || "";
  const [enabled, toggle] = useState(!!initial),
    [selected, select] = useState(initial === "1" ? "" : initial);
  const [q, query] = useState(""),
    [state, setState] = useState(""),
    [market, setMarket] = useState(""),
    [county, setCounty] = useState(""),
    [limit, more] = useState(30);
  const { data, status } = useDirectory(enabled);
  const [atlas, setAtlas] = useState(
    initial ? areaMode(params.get("areas")) : "",
  );
  const [scope, setScope] = useState("");
  const picked = profile(data, selected);
  const overview = !!atlas && !picked;
  const file = enabled ? (overview ? atlas : picked?.territoryFile) : undefined;
  const { shapes, status: areaStatus } = useAreaFile(data, file);
  const waiting = !!file && !shapes;
  const focus = useRef(!!selected || !!atlas);
  const open = useRef(expand);
  open.current = expand;
  const results = useMemo(
    () =>
      data && enabled
        ? searchUtilities(data, q, state, market, county, here).filter(
            (k) =>
              !overview ||
              (hasArea(data.profiles[k], atlas) &&
                inSource(data.profiles[k], scope)),
          )
        : [],
    [data, q, state, market, county, enabled, overview, atlas, scope],
  );
  const states = useMemo(
    () =>
      Array.from(
        new Set(Object.values(data?.profiles ?? {}).map((p) => p.state)),
      ).sort(),
    [data],
  );
  const areas = useMemo(
    () =>
      data && enabled && !waiting
        ? file && shapes
          ? publishedAreas(picked ? [selected] : results, shapes)
          : reportingAreas(data, results, picked ? selected : "")
        : undefined,
    [data, results, enabled, picked, selected, waiting, file, shapes],
  );
  useEffect(() => {
    const url = new URL(location.href);
    if (enabled) url.searchParams.set("utilities", picked ? selected : "1");
    else url.searchParams.delete("utilities");
    if (enabled && atlas) url.searchParams.set("areas", atlas);
    else url.searchParams.delete("areas");
    if (!enabled || data) history.replaceState(history.state, "", url);
  }, [enabled, selected, picked, data, atlas]);
  useEffect(() => {
    if (!map || !areas) return;
    const source = "utility-areas";
    map.addSource(source, { type: "geojson", data: areas, maxzoom: 13 });
    map.addLayer(
      {
        id: source,
        type: "fill",
        source,
        paint: {
          "fill-color": overview
            ? [
                "match",
                ["get", "color"],
                0,
                "#36d6c3",
                1,
                "#5daaff",
                2,
                "#be9bff",
                3,
                "#c7ed73",
                "#f7ba64",
              ]
            : picked?.territory || picked?.territoryFile
              ? "#55ccff"
              : picked
                ? "#22ff88"
                : [
                    "step",
                    ["get", "count"],
                    "#448c92",
                    2,
                    "#3bc5ae",
                    4,
                    "#22ff88",
                    6,
                    "#c7ff6b",
                  ],
          "fill-opacity": overview
            ? raised
              ? 0.34
              : 0.63
            : picked?.territory || picked?.territoryFile
              ? 0.44
              : picked
                ? 0.36
                : raised
                  ? 0.1
                  : 0.24,
        },
      },
      "borders",
    );
    map.addLayer(
      {
        id: "utility-outline",
        type: "line",
        source,
        paint: {
          "line-color": overview
            ? "#cedfff"
            : picked?.territory || picked?.territoryFile
              ? "#72dfff"
              : "#7efec3",
          "line-width": picked ? 1.5 : 0.55,
          "line-opacity": picked ? 0.97 : raised ? 0.16 : 0.48,
        },
      },
      "borders",
    );
    if (raised && picked) {
      // About the same height on screen at every zoom.
      const slab = (zoom: number) => (12 * 40075016) / (512 * 2 ** zoom);
      map.addLayer({
        id: "utility-raised",
        type: "fill-extrusion",
        source,
        paint: {
          "fill-extrusion-color":
            picked.territory || picked.territoryFile ? "#55ccff" : "#22ff88",
          "fill-extrusion-opacity": 0.3,
          "fill-extrusion-height": [
            "interpolate",
            ["exponential", 0.5],
            ["zoom"],
            2,
            slab(2),
            13,
            slab(13),
          ],
        },
      });
    }
    if (picked?.assets.length) {
      const codes = Array.from(new Set(picked.assets.map((a) => String(a[0]))));
      map.addLayer(
        {
          id: "utility-assets",
          source: "plants",
          type: "circle",
          filter: ["in", ["to-string", ["get", "ref"]], ["literal", codes]],
          paint: {
            "circle-radius": 8,
            "circle-color": "transparent",
            "circle-stroke-width": 2,
            "circle-stroke-color": "#ffbc4c",
          },
        },
        "plants",
      );
    }
    if (picked?.referencePlace && !picked.territoryFile) {
      const [name, lng, lat] = picked.referencePlace;
      map.addSource("utility-place", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: { name },
          geometry: { type: "Point", coordinates: [lng, lat] },
        },
      });
      map.addLayer({
        id: "utility-place",
        type: "circle",
        source: "utility-place",
        paint: {
          "circle-color": "#55ccff",
          "circle-radius": 7,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });
      if (focus.current)
        map.easeTo({ center: [lng, lat], zoom: 8, duration: 550 });
      focus.current = false;
    }
    if (focus.current && (picked || overview) && areas.features.length) {
      const coords = areas.features.flatMap(({ geometry: g }) =>
        g.type === "Polygon" ? g.coordinates.flat() : g.coordinates.flat(2),
      );
      let west = 180,
        east = -180,
        north = -90,
        south = 90;
      const western = coords.some(([lng]) => lng < 0);
      for (const [x, y] of coords) {
        // World copies are off. Keep Alaska's western Aleutians from
        // expanding an otherwise US-only viewport to the whole planet.
        if (x > 0 && western) continue;
        west = Math.min(west, x);
        east = Math.max(east, x);
        north = Math.max(north, y);
        south = Math.min(south, y);
      }
      if (west < east)
        map.fitBounds(
          [
            [west, south],
            [east, north],
          ],
          {
            padding: {
              top: 42,
              // The globe's panel stands over the lower part of the map.
              bottom: raised
                ? map.getContainer().clientHeight * 0.4
                : Math.min(120, map.getContainer().clientHeight / 4),
              left: Math.min(78, map.getContainer().clientWidth / 6),
              right: Math.min(78, map.getContainer().clientWidth / 6),
            },
            maxZoom: 12,
            duration: 600,
          },
        );
      focus.current = false;
    }
    function click(e: MapMouseEvent) {
      if (picked?.territory || picked?.territoryFile || !map) return;
      const hits = map.queryRenderedFeatures(e.point);
      if (
        hits.some((h) =>
          [
            "plants",
            "stations",
            "twins",
            "exposure",
            ...(region === "national" ? [] : ["lines"]),
          ].includes(h.layer.id),
        )
      )
        return;
      const code = hits.find((h) => h.layer.id === source)?.properties.id;
      if (!code) return;
      if (overview) {
        choose(code);
        return;
      }
      setCounty(code);
      setState("");
      setMarket("");
      query("");
      select("");
      more(30);
      open.current();
    }
    map.on("click", click);
    return () => {
      map.off("click", click);
      if (!map.getStyle()) return;
      for (const name of [
        "utility-raised",
        "utility-assets",
        "utility-outline",
        source,
      ])
        if (map.getLayer(name)) map.removeLayer(name);
      if (map.getLayer("utility-place")) map.removeLayer("utility-place");
      if (map.getSource("utility-place")) map.removeSource("utility-place");
      if (map.getSource(source)) map.removeSource(source);
    };
  }, [map, areas, picked, raised, overview]);
  function reset() {
    select("");
    more(30);
    setCounty("");
    focus.current = !!atlas;
  }
  const close = useRef(collapse);
  close.current = collapse;
  const choose = useCallback((k: string) => {
    focus.current = true;
    select(k);
    close.current();
  }, []);
  const controls = (
    <div className="utility-box">
      <button
        className="utility-toggle"
        aria-expanded={enabled}
        onClick={() => toggle(!enabled)}
      >
        <Building2 size={16} /> Utilities{" "}
        <small>{enabled ? "On" : "Off"}</small>
        <ChevronDown size={13} />
      </button>
      {enabled &&
        (!data ? (
          status
        ) : (
          <div className="utility-inner">
            {waiting && areaStatus}
            {picked ? (
              <>
                <small>
                  {picked.territory || picked.territoryFile
                    ? territorySource(picked).label
                    : picked.referencePlace
                      ? "Community reference"
                      : "Reporting counties · 2025"}
                </small>
                <strong>{picked.name}</strong>
                {relationships?.(
                  selected,
                  picked,
                  shapes?.[selected] ?? picked.territory,
                )}
                <span>
                  {picked.state} · EIA {picked.id} · {picked.type}
                </span>
                {picked.referencePlace && !picked.territoryFile ? (
                  <span>
                    Blue dot · {picked.referencePlace[0]} · Census place only.
                    Service area unavailable.
                  </span>
                ) : picked.territory || picked.territoryFile ? (
                  <span>
                    {!waiting && "Blue outline · "}
                    <a
                      href={territorySource(picked).url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {territorySource(picked).name}
                    </a>
                    . Service exceptions apply.
                  </span>
                ) : (
                  <span>
                    {picked.counties.length} reporting counties · Confirm
                    service by address.
                  </span>
                )}
                {areaNote(picked) && <span>{areaNote(picked)}</span>}
                {picked.archiveName && (
                  <span>
                    Archive label · {picked.archiveName}. Check current service
                    directly.
                  </span>
                )}
                {picked.assets.length > 0 &&
                  !["AK", "HI"].includes(picked.state) && (
                    <span>
                      Gold rings mark associated plants on this map, independent
                      of plant filters.
                    </span>
                  )}
                <a
                  className="utility-go"
                  href={gridHref({ utility: selected, region })}
                >
                  Rates, incentives & assets <ArrowUpRight size={15} />
                </a>
                {(picked.territoryFile || picked.territory) && (
                  <AreaCredits mode={picked.state.toLowerCase()} />
                )}
                <button onClick={reset}>Browse utilities</button>
              </>
            ) : (
              <>
                <label className="utility-geography">
                  Map coverage
                  <select
                    aria-label="Map coverage"
                    value={atlas}
                    onChange={(e) => {
                      reset();
                      query("");
                      setMarket("");
                      setState("");
                      setScope("");
                      setAtlas(e.target.value);
                      focus.current = !!e.target.value;
                    }}
                  >
                    <option value="">Reporting counties</option>
                    <option value="us">All published service areas</option>
                    <optgroup label="By state">
                      {areaStates.map((k) => (
                        <option value={k} key={k}>
                          {areaSources[k].state}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                {overview && (
                  <>
                    {region === "national" && (
                      <div className="utility-jump">
                        {["us", "48", "ak", "hi"].map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => {
                              const next = k === "48" ? "us" : k;
                              reset();
                              query("");
                              setMarket("");
                              setState("");
                              setScope("");
                              setAtlas(next);
                              focus.current = false;
                              const extent: Record<
                                string,
                                [[number, number], [number, number]]
                              > = {
                                us: [
                                  [-179, 18],
                                  [-66, 72],
                                ],
                                "48": [
                                  [-125, 24],
                                  [-66, 50],
                                ],
                                ak: [
                                  [-179, 51],
                                  [-130, 72],
                                ],
                                hi: [
                                  [-160.5, 18.7],
                                  [-154.7, 22.3],
                                ],
                              };
                              map?.fitBounds(extent[k], {
                                padding: 32,
                                duration: 500,
                              });
                            }}
                          >
                            {k === "48"
                              ? "Lower 48"
                              : k === "us"
                                ? "All US"
                                : k.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    )}
                    <select
                      aria-label="Boundary source"
                      value={scope}
                      onChange={(e) => {
                        setScope(e.target.value);
                        more(30);
                        focus.current = true;
                      }}
                    >
                      <option value="">All boundary sources</option>
                      <option value="local">Agency & utility maps</option>
                      <option value="certificate">
                        Certificate maps · AK, KS, MS
                      </option>
                      <option value="archive">
                        Historical estimates · 2022
                      </option>
                    </select>
                    <span>
                      {atlas === "us"
                        ? "50 states + DC · Simplified preview"
                        : areaSources[atlas].state}
                      .{" "}
                      {format(
                        results.filter((k) => data.profiles[k].archiveName)
                          .length,
                      )}{" "}
                      historical estimates. Gaps indicate missing data. Select
                      an area to check its source.
                    </span>
                    {!results.length && (
                      <span>
                        No outlines for this filter. Choose all sources or
                        reporting counties.
                      </span>
                    )}
                    <AreaCredits mode={atlas} />
                  </>
                )}
                {county ? (
                  <button onClick={reset}>
                    {data.counties[county].name}, {data.counties[county].state}{" "}
                    ×
                  </button>
                ) : (
                  <>
                    <input
                      type="search"
                      aria-label="Find a utility"
                      placeholder="Company, county or EIA ID"
                      value={q}
                      onChange={(e) => {
                        reset();
                        query(e.target.value);
                      }}
                    />
                    <div className="utility-filters">
                      {!overview && (
                        <select
                          aria-label="Utility state"
                          value={state}
                          onChange={(e) => {
                            reset();
                            setState(e.target.value);
                          }}
                        >
                          <option value="">All states</option>
                          {states.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      )}
                      <select
                        aria-label="Reported ISO"
                        value={market}
                        onChange={(e) => {
                          reset();
                          setMarket(e.target.value);
                        }}
                      >
                        <option value="">All ISOs</option>
                        {[
                          "ERCOT",
                          "MISO",
                          "PJM",
                          "SPP",
                          "CAISO",
                          "NYISO",
                          "ISO-NE",
                        ].map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
                <span>
                  {format(results.length)}{" "}
                  {results.length === 1 ? "profile" : "profiles"} · EIA 2025
                </span>
                <div className="utility-list">
                  {results.map((k, i) =>
                    i >= limit ? null : (
                      <button key={k} onClick={() => choose(k)}>
                        {aliases[data.profiles[k].id] ?? data.profiles[k].name}
                        <small>
                          {overview && data.profiles[k].archiveName
                            ? "2022 · "
                            : ""}
                          {data.profiles[k].state}
                        </small>
                      </button>
                    ),
                  )}
                  {results.length > limit && (
                    <button onClick={() => more(limit + 50)}>Show more</button>
                  )}
                </div>
                {!overview && (
                  <>
                    <span>
                      Pick a reporting county. Brighter fills show more matching
                      utilities. ISO flags are self-reported. Service varies by
                      address.
                    </span>
                    {["texas", "national"].includes(region) && (
                      <button
                        onClick={() => {
                          reset();
                          choose("1015-TX");
                        }}
                      >
                        Explore Austin Energy boundary ↗
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        ))}
    </div>
  );
  return {
    controls,
    reveal: (id: string) => {
      toggle(true);
      focus.current = true;
      select(id);
      open.current();
      requestAnimationFrame(() =>
        document
          .querySelector(".utility-toggle")
          ?.scrollIntoView({ block: "nearest" }),
      );
    },
    data,
    enabled,
    picked,
    results,
    choose,
    /** Outlines of every listed utility, when the service areas are shown. */
    areas: overview ? shapes : undefined,
  };
}
export type Utilities = ReturnType<typeof useUtilities>;
function Detail({ p, k, data }: { p: Profile; k: string; data: Directory }) {
  const links = (programs[k] ?? []).filter(
    ([, url]) => !offers[k]?.some((offer) => offer[2] === url),
  );
  const others = Object.keys(data.profiles).filter(
    (x) => x !== k && data.profiles[x].id === p.id,
  );
  return (
    <>
      <div className="ud-intro">
        <div>
          <small>
            {p.type} / {p.state} / EIA {p.id}
          </small>
          <h1>{p.name}</h1>
          <p>
            {aliases[p.id] && aliases[p.id] + " · "}
            {p.markets.join(" · ") || "ISO participation unavailable"} ·{" "}
            {p.counties.length} reporting{" "}
            {p.counties.length === 1 ? "county" : "counties"}
          </p>
          {others.length > 0 && (
            <p>
              Other reports{" "}
              {others.map((x) => (
                <a key={x} href={gridHref({ region, utility: x })}>
                  {data.profiles[x].state}{" "}
                </a>
              ))}
            </p>
          )}
        </div>
        <a
          className="utility-go"
          href={gridHref({
            region:
              p.state === "TX"
                ? "texas"
                : ["MN", "IA", "MI", "IN"].includes(p.state)
                  ? "miso"
                  : p.state === "VT"
                    ? "isone"
                    : p.state === "KY"
                      ? "pjm"
                      : "national",
            utilities: k,
          })}
        >
          View{" "}
          {p.territory || p.territoryFile
            ? "service area"
            : p.referencePlace
              ? "community"
              : "counties"}{" "}
          on map <ArrowUpRight size={16} />
        </a>
      </div>
      <div className="ud-panels">
        <section>
          <h2>Rates & usage</h2>
          <Tariffs code={k} id={p.id} />
          <p>
            Annual revenue per kWh in cents, by service and balancing authority.
            These averages exclude individual contract terms.
          </p>
          {!p.sales.length && <p>No matching 2025 sales or delivery report.</p>}
          {p.sales.map((row, i) => (
            <div className="ud-row" key={i}>
              <h3>
                {row.service} · {row.ba}
                {row.imputed ? " · Imputed" : ""}
              </h3>
              {row.service === "Delivery" && (
                <p>Delivery only. Retail electricity charges are separate.</p>
              )}
              <div className="ud-pair">
                <div>
                  <b>{format(row.customers)}</b>Customers
                </div>
                <div>
                  <b>{format(row.mwh)}</b>MWh per year
                </div>
              </div>
              {["Residential", "Commercial", "Industrial", "All sectors"].map(
                (label, j) => (
                  <div className="ud-metric" key={label}>
                    {label}
                    <strong>
                      {row.rates[j] == null
                        ? "—"
                        : row.rates[j]!.toFixed(2) + "¢"}
                    </strong>
                  </div>
                ),
              )}
            </div>
          ))}
          <a
            href="https://openei.org/wiki/Utility_Rate_Database"
            target="_blank"
            rel="noreferrer"
          >
            Utility Rate Database ↗
          </a>
        </section>
        <section>
          <h2>Incentives & programs</h2>
          {p.charging && (
            <div className="ud-row">
              <a
                target="_blank"
                rel="noreferrer"
                href={"https://afdc.energy.gov/laws/utilities/" + p.charging.id}
              >
                EV programs · DOE directory ↗
              </a>
              {Object.entries(p.charging.topics).map(([sector, items]) => (
                <p key={sector}>
                  <b>{sector}</b> · {items.join(" · ")}
                </p>
              ))}
              <p>
                Provider listing across service areas. Confirm local
                eligibility, funding and rate terms.
              </p>
            </div>
          )}
          {links.length || offers[k] ? (
            <>
              <p>
                Check eligibility, availability and current terms with the
                provider.
              </p>
              <Offers code={k} />
              {links.map(([label, url]) => (
                <a
                  className="ud-link"
                  href={url}
                  key={url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {label} ↗
                </a>
              ))}
            </>
          ) : (
            <p>Check the provider for current efficiency and rebate offers.</p>
          )}
          <a
            className="ud-link"
            href={"https://afdc.energy.gov/laws/state_summary?state=" + p.state}
            target="_blank"
            rel="noreferrer"
          >
            State transportation incentives · {p.state} ↗
          </a>
          {p.programs.length > 0 ? (
            <>
              <p>
                Reported 2025 activity. Incentives are program totals across
                customers.
              </p>
              {p.programs.map((a, i) => (
                <div className="ud-row" key={i}>
                  <h3>
                    {a.kind} · {a.ba}
                  </h3>
                  {a.installations != null ? (
                    <div className="ud-metric">
                      {format(a.installations)} installations
                      <strong>
                        {format(a.solarMW)} MW {a.basis}
                      </strong>
                    </div>
                  ) : a.sectors ? (
                    <span>{a.sectors.join(" · ")}</span>
                  ) : (
                    <>
                      <div className="ud-metric">
                        Customer incentives
                        <strong>
                          {a.incentives == null
                            ? "—"
                            : "$" + format(a.incentives * 1000)}
                        </strong>
                      </div>
                      <div className="ud-metric">
                        Savings · MWh<strong>{format(a.savings)}</strong>
                      </div>
                      {a.enrolled != null && (
                        <div className="ud-metric">
                          Enrolled customers
                          <strong>{format(a.enrolled)}</strong>
                        </div>
                      )}
                      {a.peakMW != null && (
                        <div className="ud-metric">
                          Peak savings<strong>{format(a.peakMW)} MW</strong>
                        </div>
                      )}
                      {a.bySector?.map((v, j) =>
                        v == null ? null : (
                          <div className="ud-metric" key={j}>
                            {
                              [
                                "Residential",
                                "Commercial",
                                "Industrial",
                                "Transportation",
                              ][j]
                            }{" "}
                            incentives<strong>${format(v * 1000)}</strong>
                          </div>
                        ),
                      )}
                    </>
                  )}
                </div>
              ))}
            </>
          ) : (
            <p>No matched 2025 program rows. Other offers may exist.</p>
          )}
        </section>
        {resources(p).length > 0 && (
          <section>
            <h2>Public data</h2>
            <p>
              Explore the publisher’s data and usage terms. These links open
              external sites.
            </p>
            {resources(p).map(([title, url]) => (
              <p key={url}>
                <a target="_blank" rel="noreferrer" href={url}>
                  {title} ↗
                </a>
              </p>
            ))}
          </section>
        )}
        <section>
          <h2>Reliability</h2>
          <p>
            Annual interruption minutes (SAIDI) and events (SAIFI) per customer.
            Compare utilities using the same reporting standard.
          </p>
          {!p.reliability.length && <p>No matching reliability report.</p>}
          {p.reliability.map(([standard, d, f, ex, ef]) => (
            <div className="ud-row" key={standard}>
              <h3>{standard} standard</h3>
              <div className="ud-metric">
                All events
                <strong>
                  {format(d)} min · {format(f)} events
                </strong>
              </div>
              <div className="ud-metric">
                Excluding major event days
                <strong>
                  {format(ex)} min · {format(ef)} events
                </strong>
              </div>
            </div>
          ))}
        </section>
        <section>
          <h2>Service geography</h2>
          {p.referencePlace && (
            <p>
              <a href="https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html">
                {p.referencePlace[0]} · Census place ↗
              </a>{" "}
              provides a geographic reference only. Confirm the service area
              with the utility.
            </p>
          )}
          {areaNote(p) && <p>{areaNote(p)}</p>}
          {p.archiveName && (
            <p>
              2022 archive · {p.archiveName}. Historical reference only. This
              estimate can include places outside the current service area.
            </p>
          )}
          {p.legacyAreas && (
            <p>
              Additional EIA labels without a current county match ·{" "}
              {p.legacyAreas.join(" · ")}.
            </p>
          )}
          {(p.territory || p.territoryFile) && (
            <AreaCredits mode={p.state.toLowerCase()} />
          )}
          {stateMaps[p.state] && !p.territoryFile && (
            <p>
              <a href={stateMaps[p.state][1]} target="_blank" rel="noreferrer">
                {stateMaps[p.state][0]} ↗
              </a>
            </p>
          )}
          {serviceMaps[k] && (
            <a target="_blank" rel="noreferrer" href={serviceMaps[k][1]}>
              {serviceMaps[k][0]} ↗
            </a>
          )}
          {p.state === "TX" && (
            <p>
              The{" "}
              <a
                target="_blank"
                rel="noreferrer"
                href="https://experience.arcgis.com/experience/a097c23753814128aba0de41bbd729cd"
              >
                Texas PUC viewer ↗
              </a>{" "}
              shows approximate areas. See{" "}
              <a
                href="https://gis.puc.texas.gov/"
                target="_blank"
                rel="noreferrer"
              >
                Electric Mapping ↗
              </a>{" "}
              for commission-approved county maps.
            </p>
          )}
          {p.territory || p.territoryFile ? (
            <p>
              {territorySource(p).label} ·{" "}
              <a href={territorySource(p).url}>{territorySource(p).name}</a>.
              Geographic reference only. Individual service exceptions can
              apply.
            </p>
          ) : (
            <p>
              County presence indicates reported distribution equipment. Confirm
              your delivery utility and retailer on your bill.
            </p>
          )}
          <details>
            <summary>Reporting counties ({p.counties.length})</summary>
            <p>
              {p.counties
                .map((i) => data.counties[i].name)
                .sort()
                .join(" · ")}
            </p>
          </details>
        </section>
      </div>
      <Wires id={p.id} code={k} />
      {(p.circuits || p.connections) && (
        <section className="ud-wires">
          <h2>Distribution & grid connections</h2>
          {p.circuits && (
            <p>
              2025 EIA-861 · {format(p.circuits[0])} distribution circuits ·{" "}
              {format(p.circuits[1])} with voltage optimization
            </p>
          )}
          {p.connections && (
            <>
              <p>
                <a
                  href="https://www.eia.gov/electricity/data/eia860/"
                  target="_blank"
                  rel="noreferrer"
                >
                  2025 EIA-860 ↗
                </a>{" "}
                identifies this utility as the transmission or distribution
                system owner at {format(p.connections.length)} plant
                connections. Individual line, station and generator ownership
                require separate records.
              </p>
              <div className="ud-scroll">
                {p.connections.map(([id, name, state, owner, kv]) => (
                  <div className="ud-row" key={id}>
                    <strong>
                      {name} · {state}
                    </strong>
                    Plant {id} · {owner}{" "}
                    {kv != null && kv > 0 && " · " + kv + " kV"}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
      <section className="ud-assets">
        <h2>Generator ownership & operations</h2>
        <p>
          EIA-860 operable units across all states for this utility ID. MW is
          full nameplate capacity. A dash indicates no matched ownership
          percentage. Wires and substations require separate evidence.
        </p>
        {!p.assets.length ? (
          <p>No matching generator records.</p>
        ) : (
          <div>
            <table>
              <thead>
                <tr>
                  {[
                    "Plant",
                    "ID / Unit",
                    "State",
                    "MW",
                    "Operator",
                    "Share",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.assets.map(([plant, name, s, unit, mw, op, f], i) => (
                  <tr key={i}>
                    <td>{name}</td>
                    <td>
                      {plant} / {unit}
                    </td>
                    <td>{s}</td>
                    <td>{format(mw)}</td>
                    <td>{op ? "Yes" : "No"}</td>
                    <td>{f == null ? "—" : format(f * 100) + "%"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p>
        2025 annual data ·{" "}
        <a href="https://www.eia.gov/electricity/data/eia861/">EIA-861</a> ·{" "}
        <a href="https://www.eia.gov/electricity/data/eia860/">EIA-860</a> ·{" "}
        <a href="https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html">
          Census counties 2024 / CT 2021
        </a>{" "}
        · Missing values shown as —
      </p>
    </>
  );
}
export function UtilityPage() {
  const k = params.get("utility") ?? "",
    { data, status } = useDirectory(true),
    p = profile(data, k);
  useEffect(() => {
    if (p) document.title = p.name + " · Pulsix Grid";
  }, [p]);
  return (
    <div className="grid utility-page">
      <div className="ud-wrap">
        <div className="ud-nav">
          <a href={gridHref({ region, utilities: p ? k : "1" })}>
            <ArrowLeft size={16} /> Pulsix Grid
          </a>
          <small>Utilities / Public records</small>
        </div>
        {!data ? (
          status
        ) : !p ? (
          <p>
            Unknown utility.{" "}
            <a href={gridHref({ region: "national", utilities: "1" })}>
              Browse the directory
            </a>
          </p>
        ) : (
          <Detail p={p} k={k} data={data} />
        )}
      </div>
    </div>
  );
}
