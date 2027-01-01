import { startMap } from "./basic.ts";
import { BasicMap, useBasicMap } from "./BasicMap.tsx";
import { BasicGlobe } from "./BasicGlobe.tsx";
import { useTrace } from "./Trace.tsx";
import {
  Relationships,
  useRelationshipPanels,
  openGraph,
} from "./Relationships.tsx";
import type { Node as GraphNode } from "./relations.ts";
import { useUtilities } from "./Utilities.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type Map as MapView } from "maplibre-gl";
import {
  ArrowUpRight,
  Maximize,
  Minus,
  Pause,
  Play,
  Plus,
  Sun,
  Moon,
  X,
  Layers3,
  Radar,
} from "lucide-react";
import { ForecastMarket } from "./AIForecast.tsx";
import {
  gridHref,
  ids,
  opensGlobe,
  markets,
  switchRegion,
  carbonView,
  type ISO,
} from "./region.ts";
import {
  comparison,
  retryDelay,
  selection,
  type Overview,
} from "./comparison.ts";
import { display, type Grid } from "./model.ts";
import { Trend } from "./HourlyPanel.tsx";
import { Carbon } from "./Carbon.tsx";
import { Globe, country, enter } from "./globe/Globe.tsx";
import { useClock, useOutput } from "./useOutput.ts";
import { rough } from "./output.ts";
import { RadarBar, Watch, useRadar, when } from "./Radar.tsx";
import { WeatherPanel, WeatherDetails, useWeather } from "./WeatherPanel.tsx";
import type { WeatherFeature } from "./weather.ts";
import type { Layer } from "./layers/sdk.ts";
import { syncLayers, layerId } from "./layers/render.ts";
import mark from "./pulsix-grid.svg?inline";
import "./national.css";
import { RegionOptions } from "./RegionOptions.tsx";
import "./radar.css";

const base = import.meta.env.BASE_URL;
const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const gw = (mw?: number | null) => (mw == null ? "—" : (mw / 1000).toFixed(1));
const color = Object.fromEntries(ids.map((id) => [id, markets[id].color]));
type Plant = {
  mw: number;
  solarMW?: number;
  area: string;
  name: string;
  ref: string;
  region: ISO | "other";
};
/** Finds the column under a point while the globe is on. */
type Solid = {
  current: ((p: { x: number; y: number }) => string | undefined) | null;
};
const standing = (grid: Grid, ref?: string) =>
  ref === undefined
    ? undefined
    : grid.layers.plants.find((f) => String(f.properties?.ref) === ref);
function fit(map: MapView) {
  const small = map.getContainer().clientWidth < 680;
  map.fitBounds(
    [
      [-125, 24.3],
      [-66, 50],
    ],
    {
      padding: {
        top: small ? 44 : 56,
        bottom: small ? 62 : 78,
        left: small ? 8 : 28,
        right: small ? 8 : 28,
      },
      duration: 0,
    },
  );
}
function mapView(
  container: HTMLElement,
  grid: Grid,
  inspect: (p: Plant | undefined) => void,
  onLoad: (map: MapView) => void,
  solid: Solid,
) {
  const map = new maplibregl.Map({
    container,
    style: {
      version: 8,
      sources: {},
      layers: [
        {
          id: "water",
          type: "background",
          paint: { "background-color": "#050e15" },
        },
      ],
    },
    attributionControl: false,
    renderWorldCopies: false,
    minZoom: 0.6,
    maxZoom: 12,
    center: [-97, 38],
    zoom: 3,
  });
  fit(map);
  map.once("load", () => {
    map.addSource("terrain", {
      type: "image",
      url: base + "assets/relief.png",
      coordinates: [
        [-130, 55],
        [-63, 55],
        [-63, 18],
        [-130, 18],
      ],
    });
    map.addLayer({
      id: "terrain",
      source: "terrain",
      type: "raster",
      paint: { "raster-opacity": 0.62 },
    });
    for (const key of ["land", "borders", "lines", "plants"])
      map.addSource(key, {
        type: "geojson",
        data: { type: "FeatureCollection", features: grid.layers[key] },
        maxzoom: 9,
      });
    map.addLayer({
      id: "land",
      source: "land",
      type: "fill",
      paint: { "fill-color": "#0c211e", "fill-opacity": 0.42 },
    });
    map.addLayer({
      id: "borders",
      source: "borders",
      type: "line",
      paint: {
        "line-color": "#7a9b93",
        "line-opacity": 0.6,
        "line-width": 0.85,
      },
    });
    map.addLayer({
      id: "lines",
      source: "lines",
      type: "line",
      paint: {
        "line-color": "#92efd3",
        "line-opacity": 0.5,
        "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.45, 7, 1.3],
      },
    });
    map.addLayer({
      id: "plants",
      source: "plants",
      type: "circle",
      paint: {
        "circle-color": [
          "coalesce",
          ["get", ["get", "region"], ["literal", color]],
          "#aab9c5",
        ],
        "circle-opacity": 0.84,
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          2,
          ["interpolate", ["linear"], ["get", "mw"], 0, 0.65, 2000, 2.2],
          7,
          ["interpolate", ["linear"], ["get", "mw"], 0, 2, 2000, 6],
        ],
      },
    });
    map.on("click", (e) => {
      const hit =
        map.getLayer("exposure") &&
        map.queryRenderedFeatures(e.point, { layers: ["exposure"] })[0];
      const p = hit
        ? grid.layers.plants.find(
            (f) => f.properties?.ref === hit.properties.ref,
          )
        : solid.current
          ? standing(grid, solid.current(e.point))
          : map.queryRenderedFeatures(e.point, { layers: ["plants"] })[0];
      inspect(p?.properties as Plant | undefined);
    });
    map.on("mouseenter", "plants", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "plants", () => {
      map.getCanvas().style.cursor = "";
    });
    onLoad(map);
  });
  return map;
}

export function National() {
  const [wantGlobe, setGlobe] = useState(() => opensGlobe(location.search));
  const render = useBasicMap(wantGlobe);
  const Basic = wantGlobe ? BasicGlobe : BasicMap;
  const root = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapView>(),
    [grid, setGrid] = useState<Grid>(),
    [error, setError] = useState(false);
  const [report, setReport] = useState<Overview>(),
    [failed, setFailed] = useState(false);
  const [active, setActive] = useState(() => selection(location.search)),
    [other, setOther] = useState(
      !new URLSearchParams(location.search).has("isos") ||
        new URLSearchParams(location.search).get("other") === "1",
    );
  const [lines, setLines] = useState(true),
    [stamp, setStamp] = useState<number>(),
    [pale, setPale] = useState(false);
  const [plant, inspect] = useState<Plant>(),
    [expanded, setExpanded] = useState(!!carbonView || openGraph);
  // The full globe. BasicGlobe stands in where it cannot run.
  const globe = wantGlobe && !render.basic;
  const solid = useRef<Solid["current"]>(null);
  const trace = useTrace(map, grid, globe);
  const panel = useRelationshipPanels(follow, map, globe);
  const utilities = useUtilities(
    map,
    () => setExpanded(true),
    () => setExpanded(false),
    globe,
    (id, p, shape) =>
      grid && (
        <Relationships
          shape={shape}
          grid={grid}
          node={{ layer: "utility", ref: id, name: p.name }}
          {...panel("utility")}
        />
      ),
  );
  function follow(node: GraphNode) {
    if (node.layer === "utility") {
      inspect(undefined);
      utilities.reveal(node.ref);
      return;
    }
    if (!grid || node.layer !== "plants") return;
    const f = standing(grid, node.ref);
    if (!f || f.geometry.type !== "Point") return;
    setReading(undefined);
    setExpanded(false);
    inspect(f.properties as Plant);
    render.actions.current?.focus(f.geometry.coordinates);
    map?.easeTo({
      center: [f.geometry.coordinates[0], f.geometry.coordinates[1]],
      zoom: 7,
      duration: 650,
    });
  }
  const [wantRadar, setRadar] = useState(
    () => new URLSearchParams(location.search).get("radar") === "1",
  );
  const radar = wantRadar && !render.basic;
  const [output, setOutput] = useState(
    () => !radar && new URLSearchParams(location.search).get("output") === "1",
  );
  // Utility columns replace the plants until one utility is chosen.
  const estimating =
    globe && output && !radar && !(utilities.enabled && !utilities.picked);
  const made = useOutput(base, estimating);
  // EIA publishes generation later than demand, so its own day is shown.
  const hours = estimating ? made.hours : undefined;
  const rows = comparison(report, active, hours);
  const row = rows.find((r) => r.t === stamp) ?? rows.at(-1);
  const all = active.length === ids.length && other;
  const visible = useMemo(
    () => [...active, ...(other ? ["other"] : [])],
    [active, other],
  );
  const outputs = useMemo(
    () => (hours && row ? made.at(row.t) : undefined),
    [hours, row?.t],
  );
  const [playing, play] = useState(false);
  useEffect(() => {
    if (!playing || !hours || !row) return;
    const next = hours[hours.indexOf(row.t) + 1];
    if (!next) return play(false);
    const timer = window.setTimeout(() => setStamp(next), 900);
    return () => clearTimeout(timer);
  }, [playing, hours, row?.t]);
  function toggleOutput() {
    play(false);
    setStamp(undefined);
    if (radar) toggleRadar();
    setOutput(!output);
  }
  function toggleRadar() {
    play(false);
    setOutput(false);
    setRadar(!radar);
    setStamp(undefined);
    setExpanded(false);
    setReading(undefined);
    document.querySelector(".us-list")?.scrollTo(0, 0);
    const url = new URL(location.href);
    if (radar) url.searchParams.delete("radar");
    else url.searchParams.set("radar", "1");
    history.replaceState(null, "", url);
  }
  const [solar, setSolar] = useState(true);
  const focusSolar = radar && solar;
  const r = useRadar(radar, map, grid, visible, focusSolar, globe);
  const hit = r.displayed.find((h) => h.ref === plant?.ref);
  const weather = useWeather(base, null, 0);
  const [reading, setReading] = useState<{ id: string; ref: string }>();
  const layer = weather.entries.find((e) => e.layer.id === reading?.id)?.layer;
  const observation =
    layer && "features" in layer
      ? (layer.features.find((f) => f.id === reading?.ref) as
          WeatherFeature | undefined)
      : undefined;
  const overlays = useRef(new Map<string, Layer>());
  useEffect(() => {
    if (!map) return;
    syncLayers(map, overlays.current, weather.entries);
    const pick = (e: maplibregl.MapMouseEvent) => {
      setReading(undefined);
      for (const { layer } of weather.entries) {
        const id = layerId(layer.id);
        if (!map.getLayer(id)) continue;
        if (
          layer.id === "weather:storms" &&
          map.queryRenderedFeatures(e.point, {
            layers: [
              "plants",
              ...(map.getLayer("exposure") ? ["exposure"] : []),
            ],
          }).length
        )
          continue;
        const point = map.queryRenderedFeatures(e.point, { layers: [id] })[0];
        if (point) {
          inspect(undefined);
          setReading({ id: layer.id, ref: point.properties.ref });
          break;
        }
      }
    };
    map.on("click", pick);
    return () => {
      map.off("click", pick);
    };
  }, [map, weather.entries]);
  const count = useMemo(
    () =>
      grid?.layers.plants.filter((p) => visible.includes(p.properties?.region))
        .length,
    [visible, grid],
  );
  useEffect(() => {
    if (!map || !plant || !radar) return;
    const point = grid?.layers.plants.find(
      (f) => f.properties?.ref === plant.ref,
    )?.geometry;
    if (point?.type !== "Point") return;
    const ring = document.createElement("div");
    ring.className = "solar-focus";
    const marker = new maplibregl.Marker({ element: ring })
      .setLngLat([point.coordinates[0], point.coordinates[1]])
      .addTo(map);
    return () => {
      marker.remove();
    };
  }, [grid, map, plant, radar]);
  useEffect(() => {
    let stopped = false,
      timer = 0,
      failures = 0;
    async function poll() {
      let missing = true;
      try {
        const r = await fetch(base + "api/national", {
          signal: AbortSignal.timeout(17000),
        });
        if (!r.ok) throw Error();
        const d: Overview = await r.json();
        missing = d.error || !d.areas.national.length;
        if (!stopped) {
          if (d.areas.national.length) setReport(d);
          setFailed(missing);
        }
      } catch {
        if (!stopped) setFailed(true);
      }
      failures = missing ? failures + 1 : 0;
      if (!stopped) timer = window.setTimeout(poll, retryDelay(failures));
    }
    poll();
    fetch(base + "data/national.json")
      .then((r) => r.json())
      .then((g: Grid & { region: string }) => {
        if (stopped) return;
        if (g.region !== "US48") throw Error();
        setGrid(g);
      })
      .catch(() => {
        if (!stopped) setError(true);
      });
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!grid || render.basic) return;
    const el = root.current!;
    const stop = startMap(
      el,
      () => mapView(el, grid, inspect, setMap, solid),
      render.fallback,
    );
    return () => {
      stop?.();
      setMap(undefined);
    };
  }, [grid, render.basic]);
  useEffect(() => {
    if (!map) return;
    const selected: maplibregl.FilterSpecification = [
      "in",
      ["get", "region"],
      ["literal", [...active, ...(other ? ["other"] : [])]],
    ];
    map.setFilter(
      "plants",
      focusSolar
        ? ["all", selected, [">", ["coalesce", ["get", "solarMW"], 0], 0]]
        : selected,
    );
    map.setPaintProperty("plants", "circle-opacity", radar ? 0.4 : 0.84);
    map.setPaintProperty("lines", "line-opacity", radar ? 0.16 : 0.5);
    map.setLayoutProperty("lines", "visibility", lines ? "visible" : "none");
    inspect(undefined);
  }, [map, active, other, lines, radar, focusSolar]);
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set("view", wantGlobe ? "3d" : "flat");
    if (output && globe) url.searchParams.set("output", "1");
    else url.searchParams.delete("output");
    history.replaceState(history.state, "", url);
  }, [globe, wantGlobe, output]);
  // Leaving the globe returns to the flat national map.
  const was = useRef(false);
  useEffect(() => {
    if (map && was.current && !globe) fit(map);
    was.current = globe;
  }, [map, globe]);
  useEffect(() => {
    if (!map || radar) return;
    const markers = active.map((id) => {
      const a = document.createElement("button");
      a.className = "iso-pin";
      a.textContent = markets[id].label;
      a.style.borderColor = color[id];
      a.setAttribute("aria-label", "Open " + markets[id].label + " map");
      a.onclick = () => (globe ? enter(map, id) : switchRegion(id));
      return new maplibregl.Marker({ element: a })
        .setLngLat(markets[id].center as [number, number])
        .addTo(map);
    });
    const sync = () =>
      markers.forEach((pin, i) => {
        pin.getElement().hidden =
          (map.getZoom() < 3.8 &&
            ["isone", "nyiso", "pjm"].includes(active[i])) ||
          map.getZoom() < 2.6;
      });
    sync();
    map.on("zoom", sync);
    return () => {
      map.off("zoom", sync);
      markers.forEach((p) => p.remove());
    };
  }, [map, active, radar, globe]);
  function choose(next: ISO[], showOthers = false) {
    setActive(next);
    setOther(showOthers);
    const url = new URL(location.href);
    if (next.length === ids.length && showOthers)
      url.searchParams.delete("isos");
    else url.searchParams.set("isos", next.join(","));
    if (showOthers && next.length !== ids.length)
      url.searchParams.set("other", "1");
    else url.searchParams.delete("other");
    history.replaceState(null, "", url);
  }
  const prev = rows.at(-2);
  const stale =
    failed ||
    (!hours && !!rows.length && Date.now() - rows.at(-1)!.t > 10800000);
  // The sun keeps real time until an hour is chosen.
  const live = !radar && !hours && stamp === undefined;
  const now = useClock(globe && live);
  const scan = radar ? r.frame?.at : undefined;
  const sunAt = scan ?? (live || !row ? now : row.t);
  const light =
    scan != null
      ? `Sunlight at the radar scan, ${time.format(scan)} UTC.`
      : live
        ? `Sunlight is live, ${time.format(now)} UTC.${row ? ` Demand is for the hour ending ${time.format(row.t)}.` : ""}`
        : row
          ? `Sunlight at the hour shown, ${time.format(row.t)} UTC.`
          : "";
  const share = plant && outputs?.get(String(plant.ref));
  return (
    <div
      className={"grid national" + (radar ? " with-radar" : "")}
      data-theme={pale ? "light" : "dark"}
    >
      <header>
        <div className="brand">
          <img src={mark} width={36} height={36} alt="" />
          <span>
            PULSIX <em>GRID</em>
          </span>
        </div>
        <select
          className="region-switch"
          aria-label="Grid region"
          value="national"
          onChange={(e) => switchRegion(e.target.value)}
        >
          <option value="national">National</option>
          <RegionOptions />
        </select>
        {!render.basic && trace.button}
        <span className="us-meta">
          50 states · Hourly demand for the Lower 48
        </span>
        {!render.basic && (
          <button
            className="radar-switch"
            aria-pressed={radar}
            onClick={toggleRadar}
          >
            <Radar /> Radar
          </button>
        )}
        <button
          className="appearance"
          aria-label="Switch appearance"
          onClick={() => setPale(!pale)}
        >
          {pale ? <Moon /> : <Sun />}
        </button>
        <a
          className="us-source"
          href="https://www.eia.gov/electricity/930-content/about.html"
          target="_blank"
          rel="noreferrer"
        >
          Sources ↗
        </a>
      </header>
      <div className="stats">
        <div>
          <label>Lower 48 demand</label>
          <strong>{gw(row?.total)}</strong> GW
        </div>
        <div>
          <label>Selected ISOs · {active.length}</label>
          <strong>{gw(row?.sum)}</strong> GW
        </div>
        <div>
          <label>{focusSolar ? "Solar sites" : "Mapped plants"}</label>
          <strong>
            {display(
              focusSolar
                ? r.sites.length
                  ? r.selected.length
                  : undefined
                : count,
            )}
          </strong>
        </div>
        <div className="us-time">
          <label>{stale ? "Delayed · " : ""}Hour ending · UTC</label>
          <b>
            {row ? time.format(row.t) : failed ? "Unavailable" : "Loading…"}
          </b>
        </div>
      </div>
      {render.notice}
      <section className="us-workspace">
        <div className={"us-list" + (expanded ? " expanded" : "")}>
          <div className="us-tools">
            <strong className="us-heading">
              <Layers3 size={16} /> Markets
            </strong>
            <button
              className="us-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <Layers3 />
              {radar ? "Solar & layers" : "Layers"}
            </button>
            <button
              aria-pressed={all}
              onClick={() => {
                choose(ids, true);
                setLines(true);
                inspect(undefined);
                setReading(undefined);
                setExpanded(false);
                if (map) (globe ? country : fit)(map);
                else render.actions.current?.fit();
              }}
            >
              National
            </button>
            <button onClick={() => choose([])}>Clear</button>
          </div>
          <div className="us-options">
            {!render.basic && utilities.controls}
            {radar && (
              <div
                className="radar-view"
                role="group"
                aria-label="Generation layer"
              >
                <button aria-pressed={solar} onClick={() => setSolar(true)}>
                  Solar exposure
                </button>
                <button aria-pressed={!solar} onClick={() => setSolar(false)}>
                  All plants
                </button>
              </div>
            )}
            {focusSolar && (
              <Watch
                r={r}
                focus={(h) => {
                  r.live();
                  setExpanded(false);
                  setReading(undefined);
                  inspect(
                    grid?.layers.plants.find((f) => f.properties?.ref === h.ref)
                      ?.properties as Plant,
                  );
                  map?.easeTo({
                    center: [h.lon, h.lat],
                    zoom: 7,
                    duration: 650,
                  });
                }}
              />
            )}
            {!render.basic && (
              <WeatherPanel
                weather={weather}
                inspect={(layer, f) => {
                  inspect(undefined);
                  setExpanded(false);
                  setReading({ id: layer.id, ref: f.id });
                  if (f.geometry.type === "Point")
                    map?.easeTo({ center: f.geometry.coordinates, zoom: 6 });
                }}
              />
            )}
            <ForecastMarket />
            <a
              className="models-link"
              href={gridHref({ models: "1", region: "national" })}
            >
              Explore model history <ArrowUpRight size={16} />
            </a>
            <Carbon />
            <small>Toggle plants and demand · Open map ↗</small>
            {ids.map((k) => (
              <div className="us-iso" key={k}>
                <label>
                  <input
                    style={{ accentColor: color[k] }}
                    type="checkbox"
                    checked={active.includes(k)}
                    onChange={(e) =>
                      choose(
                        ids.filter((id) =>
                          id === k ? e.target.checked : active.includes(id),
                        ),
                        other,
                      )
                    }
                  />
                  {markets[k].label}
                </label>
                <button
                  className="only"
                  aria-label={"Show only " + markets[k].label}
                  onClick={() => choose([k])}
                >
                  Only
                </button>
                <b>
                  {gw(row?.readings[k])} <small>GW</small>
                </b>
                <button
                  aria-label={"Explore " + markets[k].label}
                  onClick={() => switchRegion(k)}
                >
                  <ArrowUpRight />
                </button>
              </div>
            ))}
            <label className="us-check">
              <input
                type="checkbox"
                checked={other}
                onChange={(e) => choose(active, e.target.checked)}
              />
              Other plants
            </label>
            <label className="us-check">
              <input
                type="checkbox"
                checked={lines}
                onChange={(e) => setLines(e.target.checked)}
              />
              Transmission ≥230 kV, ≥50 in AK and HI
            </label>
            <Trend
              points={
                all || !active.length
                  ? rows.flatMap((r) =>
                      r.total == null ? [] : [[r.t, r.total]],
                    )
                  : rows.flatMap((r) => (r.sum == null ? [] : [[r.t, r.sum]]))
              }
              at={row?.t ?? 0}
              label={
                (all || !active.length ? "Lower 48" : "Selected ISOs") +
                " · 24 h"
              }
            />
            <small>
              National demand includes other areas. Selected demand requires all
              checked ISOs for the same hour. Lines show geographic context
              across markets.
            </small>
          </div>
        </div>
        <main>
          <div id="map" ref={root} />
          {render.basic && grid && (
            <Basic
              grid={grid}
              actions={render.actions}
              layers={{ lines, plants: true }}
              regions={visible}
              colors={color}
              selected={plant ? String(plant.ref) : undefined}
              select={(layer, p) => {
                inspect(layer === "plants" ? (p as Plant) : undefined);
                setExpanded(false);
              }}
            />
          )}
          {!render.basic && trace.panel}
          {!map && (!render.basic || error) && (
            <div className="notice panel">
              {error ? "National map unavailable" : "Loading national grid…"}
            </div>
          )}
          {observation && layer && (
            <div className="us-plant panel">
              <button
                aria-label="Close weather"
                onClick={() => setReading(undefined)}
              >
                <X />
              </button>
              <WeatherDetails layer={layer} feature={observation} />
            </div>
          )}
          {plant && !observation && (
            <div className="us-plant panel">
              <button
                aria-label="Close plant"
                onClick={() => inspect(undefined)}
              >
                <X />
              </button>
              <strong>{plant.name}</strong>
              {!!plant.solarMW && (
                <p>
                  {plant.solarMW} MW solar ·{" "}
                  {hit && r.frame ? when(hit, r.frame.at) : "Output unknown"}
                </p>
              )}
              <p>
                {display(plant.mw)} MW nameplate · EIA {plant.ref}
              </p>
              {share && (
                <p>
                  About {rough(share.mw)} MW estimated for this hour, from its
                  area’s total by fuel.
                  {share.unknown > 0 &&
                    ` Leaves out ${rough(share.unknown)} MW with no report.`}
                </p>
              )}
              {grid && (
                <Relationships
                  grid={grid}
                  {...panel("detail")}
                  node={{
                    layer: "plants",
                    ref: String(plant.ref),
                    name: plant.name,
                  }}
                />
              )}
              {plant.region === "other" ? (
                <small>{plant.area || "No balancing authority listed"}</small>
              ) : (
                <button onClick={() => switchRegion(plant.region)}>
                  Explore {markets[plant.region].label}
                  <ArrowUpRight />
                </button>
              )}
            </div>
          )}
          <div className="controls">
            <button
              className="panel"
              aria-label="Zoom in"
              onClick={() =>
                map ? map.zoomIn() : render.actions.current?.zoom(1.5)
              }
            >
              <Plus />
            </button>
            <button
              className="panel"
              aria-label="Zoom out"
              onClick={() =>
                map ? map.zoomOut() : render.actions.current?.zoom(1 / 1.5)
              }
            >
              <Minus />
            </button>
            <button
              className="panel"
              aria-label="Fit United States"
              onClick={() => {
                inspect(undefined);
                setReading(undefined);
                if (map) (globe ? country : fit)(map);
                else render.actions.current?.fit();
              }}
            >
              <Maximize />
            </button>
            <button
              className="panel"
              aria-label="Globe"
              aria-pressed={wantGlobe}
              onClick={() => {
                inspect(undefined);
                setGlobe(!wantGlobe);
              }}
            >
              3D
            </button>
          </div>
          {globe && map && grid && (
            <Globe
              map={map}
              grid={grid}
              at={sunAt}
              light={light}
              output={outputs}
              estimating={{
                on: output,
                status: outputs
                  ? `Output is estimated for ${display(outputs.size)} plants. EIA’s hourly reports cover the Lower 48 and arrive about a day late.`
                  : made.failed
                    ? "Hourly generation is unavailable, so columns show nameplate."
                    : "Loading hourly generation…",
              }}
              toggleOutput={toggleOutput}
              visible={visible}
              solar={focusSolar}
              utilities={utilities}
              solid={solid}
              color={color}
            />
          )}
          {radar ? (
            <RadarBar r={r} />
          ) : (
            <div className="us-slider panel">
              {hours && (
                <button
                  aria-label={playing ? "Pause" : "Play the day"}
                  onClick={() => {
                    if (!playing && row?.t === hours.at(-1)) setStamp(hours[0]);
                    play(!playing);
                  }}
                >
                  {playing ? <Pause size={16} /> : <Play size={16} />}
                </button>
              )}
              <time>
                {row
                  ? time.format(row.t) + " UTC"
                  : failed
                    ? "No report"
                    : "Loading…"}
                {stale ? " · Delayed" : ""}
              </time>
              <input
                aria-label="National hour ending"
                type="range"
                min={0}
                max={Math.max(0, rows.length - 1)}
                disabled={!prev}
                value={row ? rows.indexOf(row) : 0}
                onChange={(e) => {
                  play(false);
                  setStamp(rows[e.target.valueAsNumber]?.t);
                }}
              />
              <button
                onClick={() => {
                  play(false);
                  setStamp(undefined);
                }}
              >
                Latest
              </button>
            </div>
          )}
          <div className="credit">
            {radar && (
              <>
                <a href="https://registry.opendata.aws/noaa-mrms-pds/">
                  NOAA MRMS radar
                </a>{" "}
                ·{" "}
              </>
            )}
            <a href="https://www.openstreetmap.org/copyright">
              © OpenStreetMap contributors · ODbL
            </a>{" "}
            · EIA · Census · Natural Earth
            {wantGlobe && " · ESA WorldCover, modified Copernicus data 2021"}
          </div>
        </main>
      </section>
    </div>
  );
}
