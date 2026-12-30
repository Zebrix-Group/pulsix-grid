import { startMap } from "./basic.ts";
import { BasicMap, useBasicMap } from "./BasicMap.tsx";
import { useTrace } from "./Trace.tsx";
import { fetchGrid } from "./fetchGrid.ts";
import { filedOwner, ownershipMatch } from "./utilityEvidence.ts";
import {
  Relationships,
  useRelationshipPanels,
  openGraph,
} from "./Relationships.tsx";
import type { Node as GraphNode } from "./relations.ts";
import { useUtilities, UtilityPage } from "./Utilities.tsx";
import {
  ForecastPanel,
  ForecastDetails,
  useOutlook,
} from "./ForecastPanel.tsx";
import type { ForecastFeature } from "./forecast.ts";
import { useWeather, WeatherPanel, WeatherDetails } from "./WeatherPanel.tsx";
import type { WeatherFeature } from "./weather.ts";
import type { LayerFeature } from "./layers/sdk.ts";
import {
  useReducer,
  useEffect,
  useState,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import maplibregl from "maplibre-gl";
import {
  Search,
  MessageCircle,
  Sun,
  Moon,
  Box,
  ChevronUp,
  Layers3,
  Bolt,
  Plus,
  Minus,
  Maximize,
  Navigation2,
  Play,
  Pause,
  X,
  ExternalLink,
  Activity,
  Download,
  Trash2,
} from "lucide-react";
import {
  profile,
  unreported,
  hourly,
  regional,
  isSpp,
  isMiso,
  stateCount,
  market,
  region,
  gridHref,
  switchRegion,
  carbonView,
} from "./region.ts";
import {
  anchors,
  change,
  cities,
  drawTwins,
  fit,
  focus,
  locate,
  setup,
  visibility,
  type Layers,
  type Solid,
} from "./map.ts";
import { Scene, overview } from "./scene/Scene.tsx";
import {
  ct,
  display,
  label,
  parseTwin,
  TwinFormatError,
  priceAt,
  sample,
  usd,
  zones,
  type Grid,
  type Twin,
  type Feeds,
  type Prices,
} from "./model.ts";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { MeterPanel, Portfolio } from "./MeterPanel.tsx";
import { parsePortfolio, type MeterTwin } from "./meter.ts";
import { exampleTwin } from "../standard/example.ts";
import { IntervalPreview } from "./IntervalPreview.tsx";
import { LayerDetails, LayerControls } from "./layers/LayerPanel.tsx";
import { featuresOf, type Layer } from "./layers/sdk.ts";
import { catalog, initialCatalog } from "./layers/catalog.ts";
import { layerId, syncLayers } from "./layers/render.ts";
import "./theme.css";
import { Models } from "./Models.tsx";
import { AIForecast, deepForecast } from "./AIForecast.tsx";
import { National } from "./National.tsx";
import { Carbon } from "./Carbon.tsx";
import { HourlyPanel } from "./HourlyPanel.tsx";
import { StatePanel } from "./StatePanel.tsx";
import { RegionOptions } from "./RegionOptions.tsx";
import { installed, kinds } from "./scene/plants.ts";
import mark from "./pulsix-grid.svg?inline";
// Name the region in the address, so a copied or reloaded link opens the same map.
if (
  region === "national" &&
  !new URLSearchParams(location.search).has("region")
) {
  const url = new URL(location.href);
  url.searchParams.set("region", region);
  history.replaceState(history.state, "", url);
}
document.title =
  region === "national"
    ? "U.S. Power Grid Map: Lower 48 Demand | Pulsix Grid"
    : `${profile.name} Power Grid Map: ${market} | Pulsix Grid`;
const base = import.meta.env.BASE_URL;
const discordUrl = "https://discord.gg/Z3UUyvvk7K";
const repo = "https://github.com/Zebrix-Group/pulsix-grid";
const hosted = base !== "/";
const exampleMode =
  (hosted || regional) &&
  new URLSearchParams(location.search).get("demo") === "1";
type Picked = { layer: string; p: Record<string, any> };
const layers = {
  lines: "Transmission",
  stations: "Substations",
  plants: "Power plants",
  counties: "County lines",
  twins: "Building twins",
  prices: regional ? "Hub prices" : "Zone prices",
};
const money = (n?: number | null) => (n == null ? "—" : n.toFixed(2));
const assetName = (key: string, p: Picked["p"]) =>
  p.name || (key === "lines" ? "Line " : "Substation ") + p.ref;
const palette = ["#22ff88", "#48e2cc", "#5ec0f7", "#4687ac", "#6c8a81"];
const url = hourly
  ? "https://www.eia.gov/electricity/930-content/"
  : isSpp
    ? "https://portal.spp.org/pages/"
    : isMiso
      ? "https://public-api.misoenergy.org/api/"
      : "https://www.ercot.com/gridmktinfo/dashboards/";
const links = unreported
  ? {}
  : hourly
    ? {
        demand: "about.html",
        netGeneration: "about.html",
        interchange: "about.html",
        fuel: "about.html",
      }
    : isSpp
      ? {
          demand: "stlf-vs-actual",
          reserves: "operating-reserves",
          fuel: "generation-mix-historical",
          storage: "generation-mix-historical",
          prices: "rtbm-lmp-by-location",
        }
      : isMiso
        ? {
            demand: "RealTimeTotalLoad",
            reserves: "CsatRealTimeReserveMargin",
            fuel: "FuelMix/Today",
            storage: "FuelMix/Today",
            prices: "MarketPricing/GetLmpConsolidatedTable",
          }
        : {
            demand: "supplyanddemand",
            reserves: "gridconditions",
            fuel: "fuelmix",
            storage: "energystorageresources",
            prices: "systemwideprices",
          };
function Chart({ prices, z, t }: { prices: Prices; z: string; t: number }) {
  const data = prices.rt.map(([end]) => priceAt(prices, end, z));
  const vals = data.flatMap((a) => a).filter((n): n is number => n != null);
  if (!vals.length) return null;
  const hi = Math.max(...vals),
    lo = Math.min(...vals);
  const start = prices.rt[0][0],
    span = Math.max(900000, prices.rt.at(-1)![0] - start);
  const x = (i: number) => 42 + (197 * (prices.rt[i][0] - start)) / span,
    y = (n: number) => 5 + (57 * (hi - n)) / Math.max(0.01, hi - lo);
  return (
    <div className="chart">
      <div className="legend">
        <b>{label(z)}</b>
        <span>Real-time</span>
        <span>Day-ahead</span>
      </div>
      <svg
        viewBox="0 0 244 68"
        role="img"
        aria-label={label(z) + " wholesale prices in dollars per MWh"}
      >
        {[5, 33, 62].map((c) => (
          <g key={c}>
            <path stroke="var(--border)" d={"M42 " + c + "H239"} />
            <text
              x="37"
              y={c + 3}
              textAnchor="end"
              fontSize="9"
              fill="var(--soft)"
            >
              {money(hi - ((hi - lo) * (c - 5)) / 57)}
            </text>
          </g>
        ))}
        {[1, 0].map((k) => (
          <path
            key={k}
            stroke={k ? "var(--muted)" : "var(--accent)"}
            strokeWidth={k ? 1.4 : 2}
            fill="none"
            d={data
              .map((r, i) =>
                r[k] == null
                  ? ""
                  : (!i ||
                    data[i - 1][k] == null ||
                    prices.rt[i][0] - prices.rt[i - 1][0] >
                      (regional ? 300000 : 900000)
                      ? "M"
                      : "L") +
                    x(i) +
                    " " +
                    y(r[k]),
              )
              .join(" ")}
          />
        ))}
        <path
          stroke="var(--text)"
          strokeDasharray="3 2"
          d={"M" + x(prices.rt.findIndex(([end]) => end === t)) + " 0v68"}
        />
      </svg>
      <div className="legend">
        <span>{ct(prices.rt[0][0])}</span>
        <span>{ct(prices.rt.at(-1)?.[0])}</span>
      </div>
    </div>
  );
}
function Panel({
  title,
  icon,
  open,
  toggle,
  children,
  side,
}: {
  title: string;
  icon: ReactNode;
  open: boolean;
  toggle: () => void;
  children: ReactNode;
  side: string;
}) {
  return (
    <aside className={side + " panel " + (open ? "expanded" : "")}>
      <button className="heading" aria-expanded={open} onClick={toggle}>
        {icon}
        {title}
        <ChevronUp size={17} />
      </button>
      {open && children}
    </aside>
  );
}
function downloadExample() {
  const data = JSON.stringify(exampleTwin(), null, 2);
  const url = URL.createObjectURL(
    new Blob([data], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "scene.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function TwinInfo({
  t,
  remove,
  g,
  zoom,
}: {
  zoom: (wide: boolean) => void;
  t: Twin;
  remove: () => void;
  g: Grid;
}) {
  const names = Object.keys(t.lanes),
    [choice, setLane] = useState(names[0] ?? ""),
    [position, setHour] = useState(0);
  // A replacement file with the same key can remove a scenario or shorten it.
  const lane = names.includes(choice) ? choice : (names[0] ?? "");
  const kw = t.lanes[lane];
  const hour = Math.min(position, (kw?.length ?? 1) - 1);
  function download() {
    const uri = URL.createObjectURL(
      new Blob([usd(t, lane, g)], { type: "text/plain" }),
    );
    const a = document.createElement("a");
    a.href = uri;
    a.download = "grid-context.usda";
    a.click();
    setTimeout(() => URL.revokeObjectURL(uri), 5000);
  }
  return (
    <>
      <h3>{t.name}</h3>
      <p>{t.heights.length} footprints · Local twin</p>
      <div className="views">
        <button onClick={() => zoom(false)}>Building</button>
        <button onClick={() => zoom(true)}>Nearby grid</button>
      </div>
      {kw && (
        <>
          <label>
            Simulated scenario
            <select
              value={lane}
              onChange={(e) => {
                setLane(e.target.value);
                setHour(0);
              }}
            >
              {names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <p>
            Simulation hour {hour + 1} ·{" "}
            <strong>{kw[hour].toFixed(1)} kW</strong>
          </p>
          <input
            aria-label="Simulation hour"
            type="range"
            min="0"
            max={kw.length - 1}
            value={hour}
            onChange={(e) => setHour(+e.target.value)}
          />
          <small>
            Simulated hourly averages, independent of the market clock.
          </small>
        </>
      )}
      <button className="outline" onClick={download}>
        <Download />
        OpenUSD context
      </button>
      <small>
        Save beside {lane ? "twin-" + lane : "site"}.usda. Includes nearby
        mapped line segments and substation points.
      </small>
      <button className="remove" onClick={remove}>
        <Trash2 />
        Remove twin
      </button>
    </>
  );
}
function Asset({ asset, close }: { asset: Picked; close: () => void }) {
  const { layer, p } = asset;
  const plant = layer === "plants";
  const ownership = filedOwner(layer, p.ref, p.name, p.kv);
  return (
    <>
      <h3>{assetName(layer, p)}</h3>
      <p>
        {plant
          ? "EIA plant " + p.ref
          : layer === "lines"
            ? "Mapped line"
            : "Mapped substation"}
      </p>
      {p.operator && <p>Operator · {p.operator}</p>}
      {!plant && (
        <>
          {p.owner && <p>OSM owner tag · {p.owner} (community report)</p>}
          {ownership ? (
            <>
              <p>Owner in filing · {ownership.owner}</p>
              <a target="_blank" rel="noreferrer" href={ownership.source}>
                {ownership.reference} ↗
              </a>
              <p>
                Historical {ownership.kind === "Line" ? "corridor" : "station"}{" "}
                evidence. Current ownership may differ.
              </p>
            </>
          ) : (
            <p>Ownership unconfirmed</p>
          )}
        </>
      )}
      {plant ? (
        <>
          <strong>{p.mw} MW nameplate</strong>
          <p>
            {Array.isArray(p.technology)
              ? p.technology.join(" · ")
              : JSON.parse(p.technology).join(" · ")}
          </p>
          <small>Balancing authority · {p.area || "Unknown"}</small>
        </>
      ) : (
        <>
          <strong>
            {p.volts
              ? p.volts
                  .split(";")
                  .map((v: string) =>
                    Number.isFinite(+v) ? +v / 1000 + " kV" : v,
                  )
                  .join(" / ")
              : "Voltage unknown"}
          </strong>
          <p>OSM {p.ref}</p>
        </>
      )}
      <p>Inventory only. Flow, loading and operating status are unavailable.</p>
      <button className="outline" onClick={close}>
        Return to {unreported ? "plants" : hourly ? "reports" : "prices"}
      </button>
    </>
  );
}
function GridApp() {
  const render = useBasicMap();
  const [g, setG] = useState<Grid>(),
    [map, setMap] = useState<maplibregl.Map>(),
    [chunks, setChunks] = useState<string[]>([]);
  const [tech, filterTech] = useState("");
  const [v, setV] = useState<Layers>(visibility),
    [kv, setKV] = useState(0),
    [zone, setZone] = useState(zones[0]);
  const [wantScene, setScene] = useState(
    () => new URLSearchParams(location.search).get("view") === "3d",
  );
  const scene = wantScene && !render.basic;
  const solid = useRef<Solid["current"]>(null);
  const [feeds, setFeeds] = useState<Feeds>({}),
    [online, setOnline] = useState(true),
    [clock, setClock] = useState(Date.now());
  const [frozen, freeze] = useState<Feeds>();
  const replay = !!frozen;
  const [index, setIndex] = useState(0),
    [playing, play] = useState(false);
  const [community, dispatch] = useReducer(catalog, undefined, initialCatalog);
  const activeLayers = useRef(new Map<string, Layer>());
  const enabledAdapters = community.entries
    .filter((e) => e.status && e.enabled)
    .map((e) => e.layer.id)
    .join(",");
  useEffect(() => {
    if (enabledAdapters)
      dispatch({ type: "refresh", feeds: online ? feeds : null });
  }, [feeds, online, enabledAdapters]);
  const [imports, setTwins] = useState<Twin[]>([]);
  const [sites, setSites] = useState<MeterTwin[]>([]);
  const [unavailable, setUnavailable] = useState(0);
  const [meterLoading, setMeterLoading] = useState(false);
  const twins = useMemo(() => [...sites, ...imports], [sites, imports]);
  const [picked, pick] = useState<Picked>(),
    [error, fail] = useState(""),
    [q, search] = useState("");
  const [light, theme] = useState(false),
    [left, L] = useState(innerWidth > 1050 || deepForecast || openGraph),
    [right, R] = useState(innerWidth > 1050 || !!carbonView);
  const container = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const panel = useRelationshipPanels(follow, map, scene);
  const utilities = useUtilities(
    map,
    () => {
      L(true);
      if (innerWidth <= 1050) R(false);
    },
    () => {
      if (innerWidth <= 1050) L(false);
    },
    scene,
    (id, p, shape) =>
      g && (
        <Relationships
          shape={shape}
          node={{ layer: "utility", ref: id, name: p.name }}
          grid={g}
          twins={twins}
          {...panel("utility")}
        />
      ),
  );
  const readings = frozen ?? feeds;
  const prices = readings.prices?.series;
  const timeline = hourly ? readings.demand?.series : prices?.rt;
  const last = Math.max(0, (timeline?.length ?? 0) - 1),
    idx = replay ? index : last,
    t = timeline?.[idx]?.[0] ?? 0;
  const weather = useWeather(base, replay ? t : null, clock);
  const outlook = useOutlook(base, !!replay, clock, g?.layers.stations);
  const overlays = useMemo(
    () => [...community.entries, ...weather.entries, ...outlook.entries],
    [community.entries, weather.entries, outlook.entries],
  );
  const selectedEntry = overlays.find(
    (e) => e.enabled && layerId(e.layer.id) === picked?.layer,
  );
  const communityFeature =
    selectedEntry &&
    featuresOf(selectedEntry.layer).find((f) => f.id === picked?.p.ref);
  useEffect(() => {
    if (picked?.layer.startsWith("community-") && !communityFeature)
      pick(undefined);
  }, [picked, communityFeature]);
  const metered = sites.find(
    (a) => a.key === picked?.p.ref && picked.layer === "twins",
  );
  const selected = imports.find(
    (a) => a.key === picked?.p.ref && picked.layer === "twins",
  );
  const trace = useTrace(map, g, scene, metered ?? selected);
  const delayed = (key: keyof Feeds) =>
    !online ||
    feeds[key]?.error ||
    clock -
      Math.min(
        feeds[key]?.updated ?? 0,
        (key === "prices" ? feeds.prices?.series?.rt : feeds[key]?.series)?.at(
          -1,
        )?.[0] ?? 0,
      ) >
      {
        reserves: isMiso ? 1800 : isSpp ? 900 : 180,
        prices: regional ? 900 : 1500,
        demand: hourly ? 10800 : 720,
        netGeneration: 129600,
        interchange: 129600,
        storage: 720,
        fuel: hourly ? 129600 : 720,
      }[key] *
        1000;
  const anyDelay = (Object.keys(links) as (keyof Feeds)[]).some(delayed);
  function inspectLayer(layer: Layer, feature: LayerFeature) {
    show(layerId(layer.id), { ref: feature.id });
    if (!map) return;
    const g = feature.geometry;
    if (g.type === "Point") focus(map, g.coordinates, 8);
    else {
      const bounds = new maplibregl.LngLatBounds();
      const path = g.type === "Polygon" ? g.coordinates[0] : g.coordinates;
      for (const position of path) bounds.extend(position);
      map.fitBounds(bounds, {
        padding:
          innerWidth > 1050
            ? { left: 270, right: 315, top: 60, bottom: 120 }
            : 45,
        duration: 600,
        maxZoom: 15,
      });
    }
  }
  function show(layer: string, p: Picked["p"]) {
    pick(layer ? { layer, p } : undefined);
    if (layer) {
      R(true);
      if (innerWidth <= 1050) L(false);
    }
  }
  useEffect(() => {
    fetchGrid(region === "national" ? "texas" : region)
      .then((grid) => {
        setG(grid);
        setChunks(grid.chunks ?? []);
      })
      .catch(() =>
        fail(
          hosted
            ? `${profile.name} layers unavailable. Reload to retry.`
            : `${profile.name} layers unavailable. Run prepare.py --region ${region}, then reload.`,
        ),
      );
    let privateTimer = 0;
    async function refreshMeters(expected: number) {
      try {
        const r = await fetch(
          base +
            (exampleMode
              ? regional
                ? `api/${region}/examples`
                : "api/examples"
              : "api/meters"),
          {
            cache: "no-store",
            headers: { "X-Grid-View": "meter-v1" },
            signal: AbortSignal.timeout(30000),
          },
        );
        if (!r.ok) throw Error();
        const portfolio = parsePortfolio(await r.json());
        if (!stopped) {
          setSites(portfolio);
          setUnavailable(Math.max(0, expected - portfolio.length));
        }
      } catch {
        if (!stopped) {
          setSites([]);
          setUnavailable(expected);
        }
      }
      if (!stopped)
        privateTimer = window.setTimeout(() => refreshMeters(expected), 300000);
    }
    fetch(base + "api/config")
      .then((r) => r.json())
      .then((d) => {
        if (exampleMode) d.meters = 3;
        if ((!regional || exampleMode) && d.meters && !stopped) {
          setMeterLoading(true);
          refreshMeters(d.meters).finally(() => setMeterLoading(false));
        }
      })
      .catch(() => {});
    let stopped = false,
      timer: number,
      first = true;
    async function poll() {
      try {
        const response = await fetch(
          base + "api/" + (regional ? region : "ercot"),
          {
            signal: AbortSignal.timeout(hosted || regional ? 22000 : 6500),
          },
        );
        if (!response.ok) throw Error();
        const d: Feeds = await response.json();
        setFeeds(d);
        setOnline(true);
      } catch {
        setOnline(false);
      }
      setClock(Date.now());
      if (!stopped)
        timer = window.setTimeout(
          poll,
          hourly ? 300000 : hosted ? 45000 : first ? 2400 : 15000,
        );
      first = false;
    }
    if (!unreported) poll();
    return () => {
      stopped = true;
      clearTimeout(privateTimer);
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!g || render.basic) return;
    const root = container.current!;
    const stop = startMap(
      root,
      () => {
        const m = setup(root, g, setMap, show, activeLayers.current, solid);
        m.on("error", (e) =>
          fail("Map error · " + e.error.message.slice(0, 95)),
        );
        return m;
      },
      render.fallback,
    );
    return () => {
      activeLayers.current.clear();
      stop?.();
      setMap(undefined);
    };
  }, [g, render.basic]);
  useEffect(() => {
    if (map) change(map, v, kv, tech, picked?.layer, picked?.p.ref);
  }, [map, v, kv, tech, picked]);
  useEffect(() => {
    if (!map) return;
    const failed = syncLayers(map, activeLayers.current, overlays);
    if (failed.length) {
      const communityFailures = failed.filter(
        (id) => !id.startsWith("weather:"),
      );
      if (communityFailures.length)
        dispatch({ type: "failed", ids: communityFailures });
      if (failed.includes("weather:storms")) weather.setAlerts(false);
      if (
        failed.some(
          (id) => id.startsWith("weather:") && id !== "weather:storms",
        )
      )
        weather.setMetric(null);
      fail("An overlay could not be drawn and was switched off.");
    }
  }, [map, overlays]);
  useEffect(() => {
    if (map) drawTwins(map, twins);
  }, [map, twins]);
  useEffect(() => {
    if (!playing) return;
    if (idx >= last) {
      play(false);
      return;
    }
    const timer = setTimeout(() => setIndex(idx + 1), 800);
    return () => clearTimeout(timer);
  }, [idx, last, playing]);
  // The 15-state road overlay is only visible at zoom 7 and above.
  useEffect(() => {
    const names = g?.roadChunks;
    if (!g || !map || !names?.length) return;
    const controller = new AbortController();
    async function ensureRoads() {
      if (!map || !names || !g || map.getZoom() < 6) return;
      map.off("zoomend", ensureRoads);
      try {
        const features = (
          await Promise.all(
            names.map(async (name) => {
              if (!/^roads-[0-9a-f]{12}\.json$/.test(name)) throw Error();
              const result = await fetch(base + "data/" + name, {
                signal: controller.signal,
              });
              if (!result.ok) throw Error();
              return result.json();
            }),
          )
        ).flat();
        if (features.length !== g.counts.roads) throw Error();
        if (!controller.signal.aborted)
          map
            .getSource<maplibregl.GeoJSONSource>("roads")
            ?.setData({ type: "FeatureCollection", features });
      } catch {
        if (!controller.signal.aborted)
          fail("Road layer unavailable. Reload to retry.");
      }
    }
    map.on("zoomend", ensureRoads);
    ensureRoads();
    return () => {
      controller.abort();
      map.off("zoomend", ensureRoads);
    };
  }, [map, g]);
  function jump(name: string) {
    setZone(name);
    pick(undefined);
    R(true);
    if (innerWidth <= 1050) L(false);
  }
  function goTwin(twin: Twin) {
    setV((prev) => ({ ...prev, twins: true }));
    show("twins", { ref: twin.key });
    render.actions.current?.focus(twin.origin);
    if (map)
      focus(
        map,
        twin.origin,
        sites.find((x) => x.key === twin.key)?.meter.zoom ?? 16.5,
        52,
      );
    document.querySelector("aside.right")?.scrollTo(0, 0);
  }
  useEffect(() => {
    if (!map) return;
    const markers: maplibregl.Marker[] = [];
    function marker(
      pos: [number, number],
      css: string,
      txt: string,
      zoom: number,
      action?: () => void,
    ) {
      const el = document.createElement(action ? "button" : "span");
      el.className = css;
      el.textContent = txt;
      el.dataset.title = txt;
      if (css === "city" && txt === "Houston") el.classList.add("coast");
      if (action)
        el.onclick = (e) => {
          e.stopPropagation();
          action();
        };
      el.dataset.min = String(zoom);
      const inward =
        regional &&
        css === "city" &&
        innerWidth < 760 &&
        pos[0] >
          (hourly
            ? (profile.bounds[0][0] + profile.bounds[1][0]) / 2
            : isSpp
              ? -98
              : -93);
      if (inward) el.classList.add("inward");
      const pin = new maplibregl.Marker({
        element: el,
        anchor: inward ? "right" : "left",
        offset: [inward ? -5 : 5, 0],
      })
        .setLngLat(pos)
        .addTo(map!);
      markers.push(pin);
      el.setAttribute("aria-label", txt);
      return el;
    }
    Object.entries(cities).forEach(([name, loc], i) => {
      const z = Object.keys(anchors).find(
        (z) => anchors[z].join() === loc.join(),
      );
      const m = marker(
        loc,
        "city",
        name,
        hourly
          ? i < (innerWidth < 760 ? 2 : 4)
            ? 0
            : 7
          : isSpp
            ? z
              ? 0
              : i < 6
                ? 5.3
                : 5.9
            : isMiso
              ? innerWidth < 760 && name === "St. Louis"
                ? 5
                : i < 6
                  ? 0
                  : z
                    ? 5
                    : 5.7
              : i < 6
                ? 0
                : i < 10
                  ? 5.8
                  : 7,
        () => focus(map, loc, 10),
      );
      if (z && v.prices && t) {
        const s = document.createElement("b");
        s.textContent = money(priceAt(prices, t, z)[0]);
        m.append(s);
        s.setAttribute("aria-label", label(z) + " RT");
        m.title = label(z) + " regional RT $/MWh · schematic label";
      }
    });
    if (!regional && v.prices && t)
      for (const z of ["Lcra", "Raybn"]) {
        const badge = marker(
          anchors[z],
          "city extra",
          label(z) + " " + money(priceAt(prices, t, z)[0]),
          7.3,
          () => jump(z),
        );
        badge.title = "Regional RT $/MWh · schematic label";
      }
    if (!regional)
      for (const [name, x, y] of [
        ["OKLAHOMA", -98, 35.6],
        ["MEXICO", -103, 27.8],
        ["GULF OF MEXICO", -95, 27.7],
        ["NEW MEXICO", -106, 34.4],
      ] as const)
        marker([x, y], "state", name, 0);
    if (v.twins)
      twins.forEach((t, i) => {
        const metered = i < sites.length;
        const pin = marker(
          t.origin,
          metered ? "pin metered" : "pin",
          t.name,
          0,
          () => goTwin(t),
        );
        if (metered) {
          pin.dataset.rank = String(i + 1);
          pin.title = t.name + " · Open meter usage";
        }
      });
    function sync() {
      const occupied: { x: number; y: number }[] = [];
      for (const m of markers) {
        const el = m.getElement();
        el.hidden =
          map!.getZoom() < Number(el.dataset.min) ||
          (el.classList.contains("state") && map!.getZoom() > 7);
        if (el.dataset.rank) {
          const z = map!.getZoom();
          el.hidden = z > 14;
          el.classList.toggle("compact", z < 9);
          const p = map!.project(m.getLngLat());
          const initial = p.y;
          while (
            occupied.some(
              (o) =>
                Math.abs(o.y - p.y) < 30 &&
                Math.abs(o.x - p.x) < (z < 9 ? 34 : 155),
            )
          )
            p.y += 31;
          occupied.push(p);
          m.setOffset([z < 9 ? -13 : 4, p.y - initial]);
        }
      }
    }
    sync();
    map.on("zoom", sync);
    return () => {
      map.off("zoom", sync);
      markers.forEach((m) => m.remove());
    };
  }, [map, t, v.prices, v.twins, twins, sites, prices?.rt.at(-1)?.[0]]);
  const results = useMemo(() => {
    if (!g || !q.trim()) return [];
    const key = q.trim().toLowerCase();
    const list = twins
      .filter((t) => t.name.toLowerCase().includes(key))
      .map((t) => ({
        layer: "twins",
        p: { name: t.name, ref: t.key } as Record<string, any>,
        f: undefined as import("geojson").Feature | undefined,
        score: -1,
      }));
    for (const layer of ["places", "plants", "stations", "lines"]) {
      for (const f of g.layers[layer]) {
        const p = f.properties!;
        const match = ownershipMatch(layer, p, key);
        const byName = p.name?.toLowerCase().includes(key);
        if (match || byName || p.ref === key)
          list.push({
            layer,
            p,
            f,
            score:
              p.name?.toLowerCase() === key ||
              (layer === "places" &&
                p.name?.toLowerCase().split(", ")[0] === key) ||
              p.ref === key
                ? 0
                : match.startsWith("Filing")
                  ? 1
                  : byName
                    ? 2
                    : match.startsWith("OSM")
                      ? 3
                      : 4,
          });
      }
    }
    return list.sort((a, b) => a.score - b.score).slice(0, 8);
  }, [q, g, twins]);
  function follow(node: GraphNode) {
    const { layer, ref } = node;
    if (layer === "utility") {
      pick(undefined);
      utilities.reveal(ref);
      return;
    }
    if (layer === "twins") {
      const t = twins.find((t) => t.key === ref);
      if (t) goTwin(t);
      return;
    }
    const f = g?.layers[layer]?.find((f) => String(f.properties?.ref) === ref);
    if (!f) return;
    setV((prev) => ({ ...prev, [layer]: true }));
    if (layer === "lines") setKV(0);
    if (layer === "plants") filterTech("");
    if (map) focus(map, locate(f), layer === "lines" ? 11 : 13);
    else render.actions.current?.focus(locate(f));
    show(layer, f.properties!);
    document.querySelector("aside.right")?.scrollTo(0, 0);
  }
  function choose({ layer, p, f }: (typeof results)[number]) {
    search("");
    if (layer === "twins") {
      goTwin(twins.find((x) => x.key === p.ref)!);
      return;
    }
    if (f) render.actions.current?.focus(locate(f));
    if (map && f) focus(map, locate(f), layer === "places" ? 10 : 13);
    if (layer !== "places") {
      setV({ ...v, [layer]: true });
      if (layer === "lines") setKV(0);
      if (layer === "plants") filterTech("");
      show(layer, p);
    } else pick(undefined);
  }
  useEffect(() => {
    if (
      !map ||
      !g ||
      (region !== "texas" && region !== "miso" && region !== "isone")
    )
      return;
    const ref = new URLSearchParams(location.search).get("filing");
    if (!ref) return;
    for (const layer of ["stations", "lines"] as const) {
      const feature = g.layers[layer].find(
        ({ properties: p }) =>
          p?.ref === ref && filedOwner(layer, ref, p.name, p.kv),
      );
      if (!feature) continue;
      setV((current) => ({ ...current, [layer]: true }));
      focus(map, locate(feature), 13);
      show(layer, feature.properties!);
      return;
    }
    fail("Filing reference not matched in this map edition.");
  }, [map, g]);
  async function load(files: FileList | null) {
    if (!files?.length) return;
    try {
      const imported = await Promise.all(
        Array.from(files, async (file) => {
          if (file.size > 12000000) throw Error();
          return parseTwin(JSON.parse(await file.text()));
        }),
      );
      if (imported.some((t) => t.key.startsWith("meter:"))) throw Error();
      const all = new Map([...imports, ...imported].map((x) => [x.key, x]));
      setTwins([...all.values()]);
      goTwin(imported.at(-1)!);
      fail("");
    } catch (error) {
      fail(
        error instanceof TwinFormatError
          ? error.message
          : "Choose scene.json with a site origin, footprints and optional simulation lanes.",
      );
    }
    if (input.current) input.current.value = "";
  }
  const fuels = useMemo(() => (g ? installed(g.layers.plants) : []), [g]);
  const total = g ? fuels.reduce((sum, f) => sum + f.mw, 0) : undefined;
  const now = replay ? t : Infinity;
  const fuel = sample(readings.fuel?.series, now, replay ? 0 : Infinity);
  const stats = hourly
    ? ([
        [
          "Demand",
          "demand",
          sample(readings.demand?.series, now, replay ? 0 : Infinity),
        ],
        [
          "Generation",
          "netGeneration",
          sample(readings.netGeneration?.series, now, replay ? 0 : Infinity),
        ],
        ["Wind", "fuel", fuel?.[0]],
        ["Solar", "fuel", fuel?.[1]],
        [
          "Interchange",
          "interchange",
          sample(readings.interchange?.series, now, replay ? 0 : Infinity),
        ],
      ] as const)
    : ([
        [
          "Demand",
          "demand",
          sample(readings.demand?.series, now, replay ? 0 : Infinity),
        ],
        [
          isSpp
            ? "Cleared reserves"
            : isMiso
              ? "Est. reserve margin"
              : "Operating reserves",
          "reserves",
          sample(
            readings.reserves?.series,
            now,
            replay ? (isMiso ? 900000 : isSpp ? 0 : 60000) : Infinity,
          ),
        ],
        ["Wind", "fuel", fuel?.[0]],
        ["Solar", "fuel", fuel?.[1]],
        [
          "Net storage",
          "storage",
          sample(readings.storage?.series, now, replay ? 0 : Infinity),
        ],
      ] as const);

  return (
    <div
      className="grid"
      data-theme={light ? "light" : "dark"}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        load(e.dataTransfer.files);
      }}
    >
      <header>
        <div className="brand">
          <img src={mark} alt="" width="36" height="36" />
          <span>
            PULSIX <em>GRID</em>
          </span>
        </div>
        <select
          className="region-switch"
          aria-label="Grid region"
          title="Switch region and reset this view"
          value={region}
          onChange={(e) => {
            if (
              (imports.length ||
                community.entries.some((entry) => entry.local)) &&
              !confirm("Switching regions clears local imports. Continue?")
            )
              return;
            switchRegion(e.currentTarget.value);
          }}
        >
          <option value="national">National</option>
          <RegionOptions />
        </select>
        <div className="search">
          <Search size={18} />
          <input
            placeholder="Places, assets, owners"
            aria-label="Search places and assets"
            value={q}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") search("");
              if (
                !render.basic &&
                e.key === "Enter" &&
                /^\d+\s+\S/.test(q.trim())
              ) {
                trace.start(q);
                search("");
              } else if (e.key === "Enter" && results.length)
                choose(results[0]);
            }}
          />
          {!render.basic && q && /^\d/.test(q.trim()) ? (
            <button
              className="trace-launch"
              onClick={() => {
                trace.start(q);
                search("");
              }}
            >
              Trace
            </button>
          ) : (
            !render.basic && trace.button
          )}
          {q && (
            <>
              <button aria-label="Clear search" onClick={() => search("")}>
                <X />
              </button>
              <div className="results panel">
                {!render.basic && /^[0-9]/.test(q.trim()) && (
                  <button
                    onClick={() => {
                      trace.start(q);
                      search("");
                    }}
                  >
                    Trace this address
                  </button>
                )}
                {results.length
                  ? results.map(({ layer, p }, i) => (
                      <button key={i} onClick={() => choose(results[i])}>
                        {assetName(layer, p)}
                        <small>
                          {layer === "places"
                            ? "Place"
                            : layers[layer as keyof Layers]}{" "}
                          · {p.ref}
                          {ownershipMatch(layer, p, q.trim().toLowerCase()) && (
                            <span style={{ display: "block" }}>
                              {ownershipMatch(layer, p, q.trim().toLowerCase())}
                            </span>
                          )}
                        </small>
                      </button>
                    ))
                  : "No matches"}
              </div>
            </>
          )}
        </div>
        <div className={"status " + (anyDelay ? "delay" : "")}>
          <i />
          {profile.name}{" "}
          <span>
            {replay
              ? "Replay"
              : unreported
                ? "Mapped grid"
                : !online
                  ? "Offline"
                  : anyDelay
                    ? "Check feeds"
                    : ct(
                        hourly
                          ? feeds.demand?.updated
                          : regional
                            ? feeds.prices?.updated
                            : feeds.reserves?.updated,
                      )}
          </span>
        </div>
        <button
          className="appearance"
          title="Switch appearance"
          aria-label="Switch appearance"
          onClick={() => theme(!light)}
        >
          {light ? <Moon /> : <Sun />}
        </button>
        <a
          className="github"
          href={repo}
          rel="noreferrer"
          target="_blank"
          aria-label="Contribute on GitHub"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16" />
          </svg>
          <span>GitHub</span>
        </a>
        <a
          className="github discord"
          href={discordUrl}
          target="_blank"
          rel="noreferrer"
          title="Join Pulsix AI on Discord"
          aria-label="Join Pulsix AI on Discord"
        >
          <MessageCircle size={18} />
          <span>Discord</span>
        </a>
        <button className="source" onClick={() => dialog.current?.showModal()}>
          Sources <ExternalLink size={14} />
        </button>
      </header>
      <div className={"stats " + (replay ? "replaying" : "")}>
        {unreported &&
          [
            { name: "Installed", mw: total },
            ...fuels.slice(0, 4).map(({ kind, mw }) => ({
              name: kinds[kind].name,
              mw,
            })),
          ].map(({ name, mw }) => (
            <div key={name} title="Nameplate capacity, not output">
              <label>{name}</label>
              <strong>{display(mw)}</strong> MW
              <small className="hour-asof">nameplate</small>
            </div>
          ))}
        {(unreported ? [] : stats).map(([name, key, value]) => (
          <div key={name} title={ct(replay ? t : feeds[key]?.updated, true)}>
            <label>
              {name}
              {delayed(key) && !replay && <small> · delayed</small>}
            </label>
            <strong>{display(value)}</strong> MW
            {hourly && !replay && (
              <small className="hour-asof">
                {ct(feeds[key]?.updated, true)}
              </small>
            )}
          </div>
        ))}
      </div>
      {render.notice}
      <main>
        <div id="map" ref={container} />
        {render.basic && g && (
          <BasicMap
            grid={g}
            actions={render.actions}
            layers={v}
            tech={tech}
            kv={kv}
            twins={twins}
            labels={cities}
            selected={picked?.p.ref}
            select={show}
          />
        )}
        {!render.basic && trace.panel}
        {((!map && !render.basic) || error) && (
          <div className="notice panel">
            {error || `Loading ${profile.name} infrastructure…`}
            {error && (
              <button onClick={() => fail("")}>
                <X />
              </button>
            )}
          </div>
        )}
        <Panel
          title="Layers"
          icon={<Layers3 />}
          side="left"
          open={left}
          toggle={() => {
            L(!left);
            if (innerWidth <= 1050) R(false);
          }}
        >
          {!render.basic && utilities.controls}
          {!replay && !unreported && (
            <AIForecast
              focus={(value) => {
                filterTech(value);
                setV((prev) => ({ ...prev, plants: true }));
                pick(undefined);
                if (innerWidth <= 1050) L(false);
              }}
            />
          )}
          {regional && (
            <small className="market-note">
              {region === "pjm"
                ? "13 states + DC"
                : stateCount === 1
                  ? "State map"
                  : `${stateCount}-state map`}{" "}
              ·{" "}
              {unreported
                ? "Lines, substations and plants on public record. No hourly reports."
                : `Lines and substations include neighboring grids. Plants use ${market} balancing authority codes.`}
            </small>
          )}
          {(hosted || regional) && !unreported && (
            <a
              className="tryDemo"
              href={gridHref({
                ...(regional && { region }),
                ...(!exampleMode && { demo: "1" }),
              })}
            >
              {exampleMode
                ? "Synthetic twins · Exit demo"
                : "Explore demo twins →"}
            </a>
          )}
          {meterLoading && (
            <p className="checking" role="status">
              <Activity size={15} />
              Checking meter connections…
            </p>
          )}
          <Portfolio
            sites={sites}
            active={metered?.key}
            select={goTwin}
            unavailable={unavailable}
          />
          {Object.entries(layers)
            .filter(([k]) => (!hourly && !render.basic) || k !== "prices")
            .map(([k, title]) => (
              <label className={"switch " + k} key={k}>
                <input
                  type="checkbox"
                  checked={v[k as keyof Layers]}
                  onChange={(e) => {
                    setV({ ...v, [k]: e.target.checked });
                    if (k === picked?.layer) pick(undefined);
                  }}
                />
                {title}
                <small>
                  {k === "prices"
                    ? "$/MWh"
                    : k === "twins"
                      ? twins.length
                      : display(g?.counts[k])}
                </small>
              </label>
            ))}
          <div className="voltage">
            <strong>Plant type</strong>
            <select
              aria-label="Plant type"
              value={tech}
              onChange={(e) => {
                filterTech(e.target.value);
                pick(undefined);
                setV({ ...v, plants: true });
              }}
            >
              {[
                "",
                "Batteries",
                "Solar",
                "Wind",
                "Natural Gas",
                "Nuclear",
                "Coal",
                "Hydroelectric",
              ].map((x) => (
                <option key={x} value={x}>
                  {x || "All"}
                </option>
              ))}
            </select>
          </div>
          <div className="voltage">
            <strong>Line voltage</strong>
            <select
              aria-label="Minimum voltage"
              value={kv}
              onChange={(e) => {
                setKV(+e.target.value);
                pick(undefined);
                setV({ ...v, lines: true });
              }}
            >
              {[0, 69, 115, 200, 345].map((x) => (
                <option key={x} value={x}>
                  {x ? x + "+ kV" : "All"}
                </option>
              ))}
            </select>
          </div>
          <div className="keys">
            {[
              "≥ 345 kV",
              "200–344",
              "115–199",
              "69–114",
              "Other / unknown",
            ].map((a, i) => (
              <span key={a}>
                <i style={{ background: palette[i] }} />
                {a}
              </span>
            ))}
          </div>
          {!render.basic && (
            <>
              <WeatherPanel weather={weather} inspect={inspectLayer} />
              {!unreported && (
                <ForecastPanel view={outlook} inspect={inspectLayer} />
              )}
              <LayerControls
                state={community}
                dispatch={(action) => {
                  if (
                    (action.type === "toggle" || action.type === "remove") &&
                    picked?.layer === layerId(action.id)
                  )
                    pick(undefined);
                  dispatch(action);
                }}
                now={clock}
                inspect={inspectLayer}
              />
            </>
          )}
          {imports.map((a) => (
            <button key={a.key} className="twinlink" onClick={() => goTwin(a)}>
              <Box />
              {a.name}
            </button>
          ))}
          <button className="outline" onClick={() => input.current?.click()}>
            <Box />
            Import twins
          </button>
          <small className="hint">Drop scene.json · Stays on device</small>
          <button className="twinlink" onClick={downloadExample}>
            <Download /> Download v1 example
          </button>
          <IntervalPreview />
        </Panel>
        <input
          ref={input}
          hidden
          multiple
          type="file"
          accept=".json"
          onChange={(e) => load(e.target.files)}
        />
        <Panel
          title={
            communityFeature
              ? selectedEntry?.layer.id === "forecast:storms"
                ? "Grid forecast"
                : selectedEntry?.layer.id.startsWith("weather:")
                  ? "Weather"
                  : "Community feature"
              : picked
                ? metered
                  ? "Meter usage"
                  : selected
                    ? "Building twin"
                    : "Asset details"
                : market +
                  (unreported ? " plants" : hourly ? " reports" : " prices")
          }
          icon={picked ? <Box /> : <Bolt />}
          open={right}
          side="right"
          toggle={() => {
            R(!right);
            if (innerWidth <= 1050) L(false);
          }}
        >
          {!picked && !unreported && <Carbon />}
          {picked ? (
            <>
              <button className="back" onClick={() => pick(undefined)}>
                ← {market}{" "}
                {unreported ? "plants" : hourly ? "reports" : "prices"}
              </button>
              {!render.basic && trace.twinButton}
              {g &&
                (metered ||
                  selected ||
                  ["plants", "stations", "lines"].includes(picked.layer)) && (
                  <Relationships
                    grid={g}
                    twins={twins}
                    {...panel("detail")}
                    node={{
                      layer: picked.layer as GraphNode["layer"],
                      ref: String(picked.p.ref),
                      name:
                        metered?.name ??
                        selected?.name ??
                        assetName(picked.layer, picked.p),
                    }}
                  />
                )}
              {selectedEntry &&
              communityFeature &&
              selectedEntry.layer.id === "forecast:storms" ? (
                <ForecastDetails
                  feature={communityFeature as ForecastFeature}
                />
              ) : selectedEntry &&
                communityFeature &&
                selectedEntry.layer.id.startsWith("weather:") ? (
                <WeatherDetails
                  layer={selectedEntry.layer}
                  feature={communityFeature as WeatherFeature}
                />
              ) : selectedEntry && communityFeature ? (
                <LayerDetails
                  entry={selectedEntry}
                  feature={communityFeature}
                  now={clock}
                />
              ) : metered ? (
                <MeterPanel
                  key={
                    metered.key + ":" + metered.meter.days[0].channels.length
                  }
                  t={metered}
                  zoom={(z) => {
                    if (map) {
                      if (z) focus(map, metered.origin, z, z > 13 ? 52 : 0);
                      else fit(map);
                    } else if (z) render.actions.current?.focus(metered.origin);
                    else render.actions.current?.fit();
                    if (innerWidth <= 1050) R(false);
                  }}
                />
              ) : selected && g ? (
                <TwinInfo
                  key={selected.key}
                  t={selected}
                  g={g}
                  zoom={(wide) => {
                    if (map)
                      focus(
                        map,
                        selected.origin,
                        wide ? 12.2 : 16.5,
                        wide ? 0 : 52,
                      );
                    else render.actions.current?.focus(selected.origin);
                    if (innerWidth < 760) R(false);
                  }}
                  remove={() => {
                    setTwins(imports.filter((x) => x !== selected));
                    pick(undefined);
                  }}
                />
              ) : picked.layer === "twins" ? (
                <p>Meter access unavailable</p>
              ) : (
                <Asset asset={picked} close={() => pick(undefined)} />
              )}
            </>
          ) : unreported ? (
            <StatePanel grid={g} />
          ) : hourly ? (
            <HourlyPanel readings={readings} t={t} replay={replay} />
          ) : (
            <>
              <small className="stamp">
                {ct(t, true)} · $/MWh {delayed("prices") ? "· delayed" : ""}
              </small>
              <div className="row labels">
                <span>{regional ? "Hub" : "Zone"}</span>
                <span>RT</span>
                <span>DA</span>
              </div>
              {zones.map((z) => {
                const [rt, da] = priceAt(prices, t, z);
                return (
                  <button
                    key={z}
                    aria-pressed={z === zone}
                    className="row"
                    onClick={() => jump(z)}
                  >
                    <span>{label(z)}</span>
                    <span>{money(rt)}</span>
                    <span>{money(da)}</span>
                  </button>
                );
              })}
              {prices && <Chart prices={prices} z={zone} t={t} />}
              <small className="hint">
                {regional
                  ? "Hub LMP · Approximate locations"
                  : "Approximate zone labels"}{" "}
                · No line telemetry
              </small>
            </>
          )}
        </Panel>
        <div className="controls">
          <div className="panel pair">
            <button
              aria-label="Zoom in"
              onClick={() =>
                map ? map.zoomIn() : render.actions.current?.zoom(1.5)
              }
            >
              <Plus />
            </button>
            <button
              aria-label="Zoom out"
              onClick={() =>
                map ? map.zoomOut() : render.actions.current?.zoom(1 / 1.5)
              }
            >
              <Minus />
            </button>
          </div>
          {!render.basic && (
            <button
              className="panel"
              aria-label="Reset north"
              onClick={() => map?.resetNorth()}
            >
              <Navigation2 />
            </button>
          )}
          <button
            className="panel"
            aria-label={"Fit " + profile.name}
            onClick={() => {
              if (map) (scene ? overview : fit)(map);
              else render.actions.current?.fit();
              pick(undefined);
            }}
          >
            <Maximize />
          </button>
          <button
            className="panel"
            aria-label="3D view"
            aria-pressed={scene}
            onClick={() =>
              render.basic ? render.showHelp() : setScene(!scene)
            }
          >
            3D
          </button>
        </div>
        {scene && map && g && (
          <Scene
            map={map}
            grid={g}
            solid={solid}
            at={t}
            live={!replay}
            feeds={readings}
            view={v}
            kv={kv}
            tech={tech}
            picked={picked?.layer === "plants" ? picked.p.ref : undefined}
            select={(f) => show("plants", f.properties ?? {})}
          />
        )}
        {!unreported && (
          <div className="timeline panel">
            <button
              aria-label={playing ? "Pause" : "Play intervals"}
              disabled={!timeline?.length}
              onClick={() => {
                if (!timeline?.length) return;
                if (!playing) {
                  freeze(readings);

                  if (idx === last) setIndex(0);
                }
                play(!playing);
              }}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <input
              type="range"
              min={0}
              max={last}
              value={idx}
              aria-label="Interval ending"
              disabled={!timeline?.length}
              onChange={(e) => {
                freeze(readings);

                setIndex(+e.target.value);
                play(false);
              }}
            />
            <time>
              {replay ? "Replay · " : ""}
              {ct(t, true)}
            </time>
            <button
              className="live"
              aria-pressed={!replay}
              onClick={() => {
                play(false);
                freeze(undefined);
              }}
            >
              {hourly || anyDelay ? "Latest" : "Live"}
            </button>
          </div>
        )}
        <div className="credit">
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap contributors · ODbL
          </a>{" "}
          · EIA · Census · Natural Earth{" "}
          {scene && "· AWS Terrain Tiles · Overture Maps · ESA WorldCover"}{" "}
          {regional && !unreported && `· ${stateCount} states`}
        </div>
      </main>
      <dialog ref={dialog}>
        <button
          className="close"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2>Sources & freshness</h2>
        <p>
          Weather uses{" "}
          <a
            href="https://aviationweather.gov/data/api/"
            target="_blank"
            rel="noreferrer"
          >
            NOAA airport observations
          </a>
          ,{" "}
          <a
            href="https://www.ncei.noaa.gov/access/crn/products.html"
            target="_blank"
            rel="noreferrer"
          >
            USCRN solar observations
          </a>{" "}
          and{" "}
          <a
            href="https://www.weather.gov/documentation/services-web-alerts"
            target="_blank"
            rel="noreferrer"
          >
            NWS alerts
          </a>
          . Market times use{" "}
          {hourly
            ? profile.timezone
            : isMiso
              ? "fixed EST (UTC−5)"
              : "Central time"}
          . Station readings can lag. Alert polygons show warning areas, not
          radar. Check official warnings for safety decisions.
        </p>
        <p>
          <a href="https://pulsixenergy.ai/grid">Pulsix Energy</a> ·{" "}
          <a href={repo} target="_blank" rel="noreferrer">
            Contribute on GitHub
          </a>{" "}
          ·{" "}
          <a href={discordUrl} target="_blank" rel="noreferrer">
            Join Discord
          </a>{" "}
          · <a href={repo + "/blob/main/LICENSE"}>MIT license</a>
          {hosted && (
            <>
              {" "}
              ·{" "}
              <a href={base + "notices.txt"} target="_blank" rel="noreferrer">
                Notices
              </a>
            </>
          )}
        </p>
        <p>
          For private contributor channels, request the Grid Contributor role in
          #help with a link to your public issue or pull request. You can also
          contribute directly on GitHub.
        </p>
        {unreported ? (
          <p>
            {profile.name} has no wholesale market and is outside the{" "}
            <a href={url + "about.html"}>EIA Hourly Electric Grid Monitor</a>,
            so this view has no demand, prices or forecasts. Lines and
            substations are community records in OpenStreetMap and can be
            incomplete. Plants are all operating EIA-860M sites in the state. A
            nearby line does not establish a service connection.
          </p>
        ) : hourly ? (
          <p>
            Source{" "}
            <a href={url + "about.html"}>EIA Hourly Electric Grid Monitor</a>.
            The map covers whole states. Plants use EIA balancing authority
            codes. A nearby line does not establish a service connection.
          </p>
        ) : isSpp ? (
          <p>
            Source <a href="https://portal.spp.org/">SPP Marketplace</a>. Pulsix
            Grid is independent of SPP. Lines, substations and weather span 17
            whole states. EIA plants use SWPP and SWPW codes and may lag changes
            in the West. Hub labels are approximate and do not establish service
            or a building connection.
          </p>
        ) : isMiso ? (
          <>
            <p>
              Source{" "}
              <a href="https://www.misoenergy.org/markets-and-operations/rtdataapis/">
                MISO public displays
              </a>{" "}
              and{" "}
              <a href="https://www.misoenergy.org/markets-and-operations/market-reports/">
                market reports
              </a>
              . Pulsix Grid is independent of MISO.
            </p>
            <p>
              Lines, substations and weather cover 15 U.S. states, including
              other operators’ territories. Plants use the EIA MISO balancing
              authority code. Manitoba is outside this map. Hub markers are
              approximate and do not establish service or a building connection.
            </p>
          </>
        ) : (
          <>
            <p>
              Source: ERCOT public data. Pulsix Grid is independent of ERCOT.
              Read the{" "}
              <a href="https://www.ercot.com/help/terms">ERCOT Terms of Use</a>.
              The dashboard is for information only.
            </p>
            <p>
              Texas geography extends beyond ERCOT. Prices are regional
              wholesale benchmarks. Map callouts indicate approximate regions.
              Neither a nearby line nor a price label identifies a building’s
              connection.
            </p>
          </>
        )}
        {Object.entries(links).map(([k, slug]) => (
          <div className="feed" key={k}>
            <a href={url + slug} target="_blank" rel="noreferrer">
              {market} {k === "netGeneration" ? "net generation" : k}
            </a>
            <small>
              {ct(feeds[k as keyof Feeds]?.updated, true)} ·{" "}
              {delayed(k as keyof Feeds)
                ? "Delayed or missing"
                : hourly
                  ? "Reported"
                  : "Current"}
            </small>
          </div>
        ))}
        {unreported ? null : hourly ? (
          <p>
            Hourly averages use the end of each reporting hour. Wind and solar
            can lag demand. Day-ahead demand forecasts cover available hours
            only. Operator prices and reserves have separate interval ends and
            access limits. Open the reports panel in Latest to check coverage.
          </p>
        ) : isSpp ? (
          <p>
            Five-minute RT and hourly DA hub prices use interval ends in Central
            time. System totals require simultaneous SPP and SWPW readings.
            Cleared reserves combine spinning and supplemental awards. Negative
            net storage means charging. Forecasts use midterm load, wind and
            solar reports with retrieval times shown. Replay grows as the
            service runs. Dashes indicate missing intervals.
          </p>
        ) : isMiso ? (
          <p>
            Fixed EST. RT shows five-minute ex-post LMP. DA shows hourly ex-post
            LMP. Replay uses matching intervals and the most recent system
            reserve margin within 15 minutes. The margin is a CSAT estimate.
            Missing data is shown as a dash. Negative battery output indicates
            charging. Forecasts use CSAT load and MISO wind and solar, with
            retrieval times shown.
          </p>
        ) : (
          <p>
            Publication times in Central time. Live shows each feed’s latest
            reading. Replay samples system readings at the selected quarter-hour
            end, using the preceding minute for reserves. Missing readings show
            a dash. RT is provisional settlement price. DA is the matching
            hourly day-ahead price. Negative storage means charging.
          </p>
        )}
        <p>
          <a href="https://www.openstreetmap.org/copyright">
            OpenStreetMap contributors
          </a>{" "}
          · {g?.osm.slice(0, 10)} ·{" "}
          <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>.
          Mapped overhead lines and substation centers. Shared segments and
          border crossings are possible. Voltage color uses the highest listed
          value. No flow, capacity confirmation or outage status.
        </p>
        <p>
          {chunks.map((s, i) => (
            <a key={s} download={s} href={base + "data/" + s}>
              OSM extract {i + 1} ↓　
            </a>
          ))}
          <a href="https://www.eia.gov/electricity/data/eia860m/">EIA-860M</a> ·{" "}
          {g?.eia} operating inventory, including standby units. Generator
          nameplate ratings summed by plant. Boundaries and places from US
          Census 2024. Primary and secondary roads from TIGER 2025 appear on
          zoom. Land and shaded relief from Natural Earth. 3D terrain from AWS
          Terrain Tiles.
        </p>
        <p>
          Import a local campus scene.json for building footprints and optional
          modeled hourly kW. Reloading clears imported scenes. Connected meters,
          when enabled, refresh separately every five minutes. Readings are
          dated utility intervals. No instantaneous building load or physical
          feeder connection is inferred. No building controls or uploads.
        </p>
      </dialog>
    </div>
  );
}
// The Energy dialog cannot read keyboard events inside a cross-origin frame.
if (
  location.origin === "https://pulsixgrid.ai" &&
  window.parent !== window &&
  new URLSearchParams(location.search).get("embed") === "1"
) {
  window.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      !document.querySelector("dialog[open]")
    ) {
      window.parent.postMessage("pulsix-grid:close", "https://pulsixenergy.ai");
    }
  });
}

createRoot(document.getElementById("root")!).render(
  new URLSearchParams(location.search).has("utility") ? (
    <UtilityPage />
  ) : new URLSearchParams(location.search).get("models") === "1" ? (
    <Models />
  ) : region === "national" ? (
    <National />
  ) : (
    <GridApp />
  ),
);
