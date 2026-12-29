import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, {
  type Map as MapView,
  type MapMouseEvent,
} from "maplibre-gl";
import {
  ids,
  markets,
  states,
  switchRegion,
  type ISO,
  type State,
} from "../region.ts";
import { display, type Grid } from "../model.ts";
import {
  imagery,
  loadManifest,
  loadTiles,
  type GlobeManifest,
  type Tiles,
} from "../scene/pack.ts";
import type { Utilities } from "../Utilities.tsx";
import { ColumnLayer, NightLayer } from "./layers.ts";
import {
  beyond,
  measures,
  owners,
  plantColumns,
  taller,
  utilityColumns,
  type MeasureId,
} from "./columns.ts";
import { kinds } from "../scene/plants.ts";
import { rough, type Estimate } from "../output.ts";
import { openSpace } from "./space.ts";
import { sun } from "../scene/sun.ts";
import scenes from "../../scenes.json" with { type: "json" };
import "../scene/scene.css";
import "./globe.css";

const assets = import.meta.env.BASE_URL + "assets/";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const flat = ["terrain", "land", "plants"];

export function country(map: MapView, duration = 2600) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  map.flyTo({
    center: [-96.5, 34.5],
    // The whole country in view, on wide screens and phones.
    zoom: Math.min(4.05, Math.log2(Math.min(width / 1000, height / 480)) + 3.7),
    pitch: width < 760 ? 34 : 44,
    bearing: 0,
    duration,
    essential: false,
  });
}
/** The two states beyond the Lower 48, with room for the panel below them. */
const far = {
  alaska: { center: [-152, 57.5], low: 48, zoom: 3.5, pitch: 36 },
  hawaii: { center: [-157.4, 19.7], low: 16.6, zoom: 6.1, pitch: 40 },
} satisfies Record<State, unknown>;
function visit(map: MapView, name: State) {
  const { center, low, zoom, pitch } = far[name];
  const { clientWidth: width } = map.getContainer();
  map.flyTo({
    // The panel is taller on phones.
    center: [center[0], width < 760 ? low : center[1]],
    zoom: zoom + Math.min(0, Math.log2(width / 800)),
    pitch,
    bearing: 0,
    duration: 2600,
    essential: false,
  });
}
/** Fly toward a market, then open its own 3D view. */
export function enter(map: MapView, id: ISO | State) {
  if (calm()) return switchRegion(id);
  map.once("moveend", () => switchRegion(id));
  map.flyTo({
    center: (id in far
      ? far[id as State].center
      : markets[id as ISO].center) as [number, number],
    zoom: id === "alaska" ? 4.6 : id === "hawaii" ? 7 : 6,
    pitch: 52,
    bearing: -12,
    duration: 1700,
  });
}

function photo(
  map: MapView,
  id: string,
  tiles: Tiles,
  min: number,
  max: number,
) {
  maplibregl.addProtocol(id, imagery(tiles));
  map.addSource(id, {
    type: "raster",
    tiles: [id + "://{z}/{x}/{y}"],
    tileSize: 256,
    minzoom: min,
    maxzoom: max,
    ...(id === "globe-ground"
      ? {
          bounds: [-125, 24.3, -66.7, 49.5] as [number, number, number, number],
        }
      : {}),
  });
  map.addLayer(
    {
      id,
      type: "raster",
      source: id,
      paint: {
        "raster-fade-duration": calm() ? 0 : 300,
        "raster-saturation": -0.15,
        "raster-brightness-max": 0.82,
      },
    },
    map.getLayer("night") ? "night" : "borders",
  );
}

export function Globe({
  map,
  grid,
  at,
  light,
  visible,
  solar,
  utilities,
  output,
  estimating,
  toggleOutput,
  solid,
  color,
}: {
  map: MapView;
  grid: Grid;
  /** The time the sun stands for, and what that time is. */
  at: number;
  light: string;
  visible: string[];
  solar: boolean;
  utilities: Utilities;
  output?: Map<string, Estimate>;
  /** Whether the estimate is on, and why it is not drawn yet. */
  estimating: { on: boolean; status: string };
  toggleOutput: () => void;
  solid: {
    current: ((p: { x: number; y: number }) => string | undefined) | null;
  };
  color: Record<string, string>;
}) {
  const [layers, setLayers] = useState<{
    columns: ColumnLayer;
    night: NightLayer;
  }>();
  const [ground, setGround] = useState<"loading" | "ready" | "none">("loading");
  const [open, setOpen] = useState(false);
  const [away, setAway] = useState<State>();
  useEffect(() => {
    const look = () => {
      const { lng, lat } = map.getCenter().wrap();
      setAway(!beyond(lng) ? undefined : lat < 35 ? "hawaii" : "alaska");
    };
    look();
    map.on("moveend", look);
    return () => {
      map.off("moveend", look);
    };
  }, [map]);
  const label = useRef<HTMLDivElement>(null);
  const { data, enabled, picked, results, areas } = utilities;
  const [measure, setMeasure] = useState<MeasureId>("energy");
  // Utility columns stand until one is chosen. Then its own plants do.
  const companies = enabled && !!data && !picked;

  useEffect(() => {
    const box = map.getContainer();
    const columns = new ColumnLayer("columns", calm()),
      night = new NightLayer();
    const added: string[] = [];
    let stopped = false;
    box.classList.add("globe");
    const closeSpace = openSpace(map, calm());
    map.setProjection({ type: "globe" });
    map.setSky({
      "atmosphere-blend": [
        "interpolate",
        ["linear"],
        ["zoom"],
        0,
        0.9,
        // The rim keeps its glow, but haze must not bleach the columns.
        3,
        0.3,
        5,
        0.15,
        7,
        0,
      ],
    });
    for (const id of flat) map.setLayoutProperty(id, "visibility", "none");
    map.addLayer(night, "borders");
    map.addLayer(columns);
    setLayers({ columns, night });
    if (!calm())
      map.jumpTo({ center: [-150, 20], zoom: 1.2, pitch: 0, bearing: 0 });
    country(map, 3800);
    void (async () => {
      const files = await loadManifest<GlobeManifest>(assets, "national");
      if (stopped) return;
      if (!files) return setGround("none");
      try {
        const world = await loadTiles(assets, files.world);
        if (stopped) return;
        photo(map, "globe-world", world, 0, 4);
        added.push("globe-world");
        const near = await loadTiles(assets, files.ground);
        if (stopped) return;
        photo(map, "globe-ground", near, 4, scenes.national.ground);
        added.push("globe-ground");
        setGround("ready");
      } catch {
        if (!stopped) setGround("none");
      }
    })();
    return () => {
      stopped = true;
      closeSpace();
      box.classList.remove("globe");
      for (const id of added) maplibregl.removeProtocol(id);
      if (!map.style) return;
      map.stop();
      for (const id of ["columns", "night", ...added]) map.removeLayer(id);
      for (const id of added) map.removeSource(id);
      for (const id of flat) map.setLayoutProperty(id, "visibility", "visible");
      map.setSky(undefined as never);
      map.setLight({});
      map.setProjection({ type: "mercator" });
      map.jumpTo({ pitch: 0, bearing: 0 });
    };
  }, [map]);

  useEffect(() => {
    if (!layers) return;
    layers.night.set(at);
    const { azimuth, elevation } = sun(at, 0, 0);
    map.setLight({
      anchor: "map",
      // MapLibre reads this direction inward, from the far side of the globe.
      position: [1.5, (540 - azimuth) % 360, 90 + elevation],
      intensity: 0.35,
    });
  }, [layers, map, at]);

  const owned = useMemo(
    () =>
      picked ? new Set(picked.assets.map((a) => String(a[0]))) : undefined,
    [picked],
  );
  const columns = useMemo(
    () =>
      companies
        ? utilityColumns(data!, results, measure, areas)
        : plantColumns(grid.layers.plants, (r) => color[r] ?? "#aab9c5", {
            visible,
            solar,
            owned,
            output,
          }),
    [
      companies,
      data,
      results,
      measure,
      areas,
      grid,
      visible,
      solar,
      owned,
      output,
      color,
    ],
  );
  useEffect(() => layers?.columns.set(columns), [layers, columns]);
  useEffect(() => {
    layers?.columns.set(columns, true);
  }, [layers, companies]);

  useEffect(() => {
    if (!layers) return;
    solid.current = (p) => (companies ? undefined : layers.columns.pick(p));
    const click = (e: MapMouseEvent) => {
      const ref = companies && layers.columns.pick(e.point);
      if (ref) utilities.choose(ref);
    };
    const names = new Map(
      grid.layers.plants.map((f) => [String(f.properties!.ref), f]),
    );
    let frame = 0;
    const move = (e: MapMouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = label.current;
        if (!el) return;
        const ref = map.isMoving() ? undefined : layers.columns.pick(e.point);
        el.hidden = !ref;
        map.getCanvas().style.cursor = ref ? "pointer" : "";
        if (!ref) return;
        if (companies) {
          const p = data!.profiles[ref];
          const { value, text } = measures[measure];
          el.textContent = `${p.name}, ${p.state} · ${text(value(p)!)}`;
        } else {
          const p = names.get(ref)!.properties!;
          const made = output?.get(ref);
          el.textContent = made
            ? `${p.name} · about ${rough(made.mw)} of ${rough(made.of)} MW, estimated`
            : `${p.name} · ${display(solar ? p.solarMW : p.mw)} MW${solar ? " solar" : ""}`;
        }
        el.style.transform = `translate(${e.point.x + 14}px, ${e.point.y - 30}px)`;
      });
    };
    map.on("click", click);
    map.on("mousemove", move);
    return () => {
      cancelAnimationFrame(frame);
      solid.current = null;
      map.off("click", click);
      map.off("mousemove", move);
    };
  }, [
    layers,
    companies,
    data,
    grid,
    map,
    measure,
    output,
    solar,
    solid,
    utilities.choose,
  ]);

  return (
    <>
      <div ref={label} className="scene-label" hidden />
      <section className="scene globe-panel panel" aria-label="Globe">
        <div className="scene-stops">
          <button onClick={() => country(map)}>United States</button>
          {ids.map((id) => (
            <button
              key={id}
              onClick={() => enter(map, id)}
              aria-label={"Fly into " + markets[id].label}
            >
              <i style={{ background: color[id] }} />
              {markets[id].label}
            </button>
          ))}
          {(Object.keys(states) as State[]).map((name) => (
            <button key={name} onClick={() => visit(map, name)}>
              {states[name].label}
            </button>
          ))}
          <button
            className="scene-key"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            Key
          </button>
        </div>
        <div className="globe-row">
          <p>{light}</p>
          {companies ? (
            <label className="globe-measure">
              Column height
              <select
                value={measure}
                onChange={(e) => setMeasure(e.target.value as MeasureId)}
              >
                {Object.entries(measures).map(([id, m]) => (
                  <option key={id} value={id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <button aria-pressed={estimating.on} onClick={toggleOutput}>
              Estimated output
            </button>
          )}
        </div>
        {away && (
          <button className="globe-enter" onClick={() => enter(map, away)}>
            Open {states[away].label} up close
          </button>
        )}
        {!companies && away && (
          <p>
            {output
              ? "Alaska and Hawaii have no hourly reports, so no output is estimated there."
              : `Plant columns in Alaska and Hawaii are drawn ${taller} times taller than elsewhere, because the plants are smaller.`}
          </p>
        )}
        {!companies && estimating.on && (
          <p role="status">{estimating.status}</p>
        )}
        {output && !picked && !companies && (
          <ul>
            {Object.values(kinds).map((k) => (
              <li key={k.name}>
                <i style={{ background: k.color }} />
                {k.name}
              </li>
            ))}
          </ul>
        )}
        {ground === "loading" && <p role="status">Loading satellite ground…</p>}
        {ground === "none" && (
          <p role="status">Satellite ground is not prepared here.</p>
        )}
        {open && (
          <>
            {companies && (
              <ul>
                {owners.map((o) => (
                  <li key={o.name}>
                    <i style={{ background: o.color }} />
                    {o.name}
                  </li>
                ))}
              </ul>
            )}
            <p>
              {companies
                ? `Column height is ${measures[measure].note}. Each stands at the middle of the ${areas ? "service area" : "counties"} a utility reports, which is not an office or a plant. Utilities that reported none have no column.`
                : picked
                  ? "Gold columns are plants associated with this utility. The raised area shows its reporting counties or service area. Height there has no meaning."
                  : output
                    ? "Column height is an estimate, not a reading of any plant. Each grid operator reports hourly generation by fuel. That total is shared across its plants of the same fuel by size, and never above nameplate. Width shows size. Plants whose fuel was not reported have no column, and storage sits flat while it charges."
                    : `Column height is ${solar ? "solar " : ""}nameplate MW, colored by market. Alaska and Hawaii have no market here, and their columns are drawn ${taller} times taller.`}{" "}
              Lines are 230 kV and above in the Lower 48 and 50 kV and above in
              Alaska and Hawaii, with no live flow shown. The dark side is in
              night. Raised radar shows echo strength, not storm altitude. Stars
              and shooting stars are decoration.
            </p>
          </>
        )}
      </section>
    </>
  );
}
