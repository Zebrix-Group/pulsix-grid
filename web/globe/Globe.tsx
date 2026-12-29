import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, {
  type Map as MapView,
  type MapMouseEvent,
} from "maplibre-gl";
import { ids, markets, switchRegion, type ISO } from "../region.ts";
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
import { energy, owners, plantColumns, utilityColumns } from "./columns.ts";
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
/** Fly toward a market, then open its own 3D view. */
export function enter(map: MapView, id: ISO) {
  if (calm()) return switchRegion(id);
  map.once("moveend", () => switchRegion(id));
  map.flyTo({
    center: markets[id].center as [number, number],
    zoom: 6,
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
  visible,
  solar,
  utilities,
  solid,
  color,
}: {
  map: MapView;
  grid: Grid;
  at: number;
  visible: string[];
  solar: boolean;
  utilities: Utilities;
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
  const label = useRef<HTMLDivElement>(null);
  const { data, enabled, picked, results } = utilities;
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
        1,
        5,
        0.7,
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

  const [fallback] = useState(Date.now);
  const time = at || fallback;
  useEffect(() => {
    if (!layers) return;
    layers.night.set(time);
    const { azimuth, elevation } = sun(time, 0, 0);
    map.setLight({
      anchor: "map",
      // MapLibre reads this direction inward, from the far side of the globe.
      position: [1.5, (540 - azimuth) % 360, 90 + elevation],
      intensity: 0.35,
    });
  }, [layers, map, time]);

  const owned = useMemo(
    () =>
      picked ? new Set(picked.assets.map((a) => String(a[0]))) : undefined,
    [picked],
  );
  const columns = useMemo(
    () =>
      companies
        ? utilityColumns(data!, results)
        : plantColumns(grid.layers.plants, (r) => color[r] ?? "#aab9c5", {
            visible,
            solar,
            owned,
          }),
    [companies, data, results, grid, visible, solar, owned, color],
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
          el.textContent = `${p.name} · ${(energy(p)! / 1e6).toFixed(1)} TWh a year`;
        } else {
          const p = names.get(ref)!.properties!;
          el.textContent = `${p.name} · ${display(solar ? p.solarMW : p.mw)} MW${solar ? " solar" : ""}`;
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
  }, [layers, companies, data, grid, map, solar, solid, utilities.choose]);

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
          <button
            className="scene-key"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            Key
          </button>
        </div>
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
                ? "Column height is electricity sold or delivered in 2025. Each stands at the middle of the counties a utility reports, which is not an office or a plant. Utilities that reported none have no column."
                : picked
                  ? "Gold columns are plants associated with this utility. The raised area shows its reporting counties or service area. Height there has no meaning."
                  : `Column height is ${solar ? "solar " : ""}nameplate MW, colored by market.`}{" "}
              Lines are 230 kV and above, with no live flow shown. The dark side
              is in night. Raised radar shows echo strength, not storm altitude.
              Stars and shooting stars are decoration.
            </p>
          </>
        )}
      </section>
    </>
  );
}
