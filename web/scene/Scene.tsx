import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapView, MapMouseEvent } from "maplibre-gl";
import type { Feature } from "geojson";
import { fit, type Layers, type Solid } from "../map.ts";
import { ct, display, type Feeds, type Grid } from "../model.ts";
import { useClock } from "../useOutput.ts";
import scenes from "../../scenes.json" with { type: "json" };
import {
  hourly,
  market,
  profile,
  region,
  states,
  unreported,
  type State,
} from "../region.ts";
import { kind, kinds, share, type Kind } from "./plants.ts";
import { bounds, loadElevation, relief } from "./terrain.ts";
import {
  loadManifest,
  loadStructures,
  loadTiles,
  type Manifest,
} from "./pack.ts";
import { useFrames } from "../Radar.tsx";
import { RadarLayer } from "../radarLayer.ts";
import type { World } from "./world.ts";
import "./scene.css";

const scene = scenes[region === "national" ? "texas" : region];
/** Where to look for the largest mapped lines, in kV. */
const corridor = "corridor" in profile ? profile.corridor : 345;
/** EIA markets report hourly. The others update every few minutes. */
const oldest = hourly ? 3_600_000 : 900_000;
const base = import.meta.env.BASE_URL;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function fly(
  map: MapView,
  center: [number, number],
  zoom: number,
  pitch: number,
  bearing: number,
  duration = 4200,
) {
  const phone = map.getContainer().clientWidth < 760;
  map.flyTo({
    center,
    zoom: phone ? zoom - 0.5 : zoom,
    pitch,
    bearing,
    duration,
    // MapLibre turns this into an instant move for reduced motion.
    essential: false,
  });
}
export function overview(map: MapView) {
  const width = map.getContainer().clientWidth;
  const [[west, south], [east, north]] = profile.bounds;
  const view = map.cameraForBounds(
    [
      [west, south],
      [east, north],
    ],
    {
      padding: width > 1050 ? { left: 150, right: 180, top: 0, bottom: 0 } : 0,
    },
  );
  // A tilted view shows more land beyond the middle, so aim nearer the viewer.
  fly(
    map,
    [(west + east) / 2, south + (north - south) * 0.36],
    (view?.zoom ?? 5) + (width > 1050 ? 0.15 : 0.35),
    52,
    -12,
    3200,
  );
}

type Stop = {
  name: string;
  /** Move there and return the plant on show, if any. */
  go: (map: MapView, world: World) => Feature | void;
};
function stops(grid: Grid): Stop[] {
  const largest = (type: Kind) =>
    grid.layers.plants
      .filter(
        (f) =>
          f.geometry.type === "Point" &&
          kind(f.properties?.technology) === type,
      )
      .sort((a, b) => b.properties!.mw - a.properties!.mw)[0];
  const list: Stop[] = [
    // Long names would push the key out of view.
    { name: profile.name.length > 14 ? market : profile.name, go: overview },
  ];
  for (const [type, name, zoom, bearing] of [
    ["wind", "Wind farm", 14.7, 28],
    ["solar", "Solar farm", 15.1, -32],
    ["nuclear", "Nuclear plant", 15.2, 34],
  ] as const) {
    const feature = largest(type);
    if (feature?.geometry.type !== "Point") continue;
    const [lng, lat] = feature.geometry.coordinates;
    list.push({
      name,
      go: (map, world) => {
        const best = type === "nuclear" ? undefined : world.showcase(type);
        fly(
          map,
          best?.at ?? [lng, lat],
          zoom,
          type === "wind" ? 74 : 70,
          bearing,
        );
        return best?.feature ?? feature;
      },
    });
  }
  // The 0.1° cell with the most mapped structures at that voltage or above.
  const cells = new Map<string, { n: number; at: [number, number] }>();
  for (const f of grid.layers.lines) {
    if (f.geometry.type !== "LineString" || (f.properties?.kv ?? 0) < corridor)
      continue;
    const path = f.geometry.coordinates;
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i];
      // Skip the short hops inside substations.
      if (Math.hypot(x - path[i - 1][0], y - path[i - 1][1]) < 0.0015) continue;
      const key = Math.floor(x * 10) + "," + Math.floor(y * 10);
      const cell = cells.get(key) ?? { n: 0, at: [x, y] };
      cell.n++;
      cells.set(key, cell);
    }
  }
  const dense = [...cells.values()].sort((a, b) => b.n - a.n)[0];
  if (dense)
    list.push({
      name: corridor + " kV lines",
      go: (map) => fly(map, dense.at, 15.2, 74, 20),
    });
  return list;
}

/** The latest radar scan, floating clear of the highest ground. */
function useRain(map: MapView, enabled: boolean, clearance: number) {
  const { frames, busy } = useFrames(
    enabled,
    3,
    Object.hasOwn(states, region) ? (region as State) : "conus",
  );
  const layer = useRef<RadarLayer>(null);
  const latest = frames.at(-1);
  useEffect(() => {
    if (!enabled) return;
    const echo = new RadarLayer(
      calm(),
      { pixels: 26, base: clearance, strength: 0.8, fade: true },
      Object.hasOwn(states, region) ? (region as State) : "conus",
    );
    layer.current = echo;
    map.addLayer(echo);
    return () => {
      layer.current = null;
      if (map.style && map.getLayer(echo.id)) map.removeLayer(echo.id);
    };
  }, [map, enabled, clearance]);
  useEffect(() => {
    layer.current?.show(latest);
  }, [map, enabled, clearance, latest]);
  return { latest, busy };
}

export function Scene({
  map,
  grid,
  solid,
  at,
  live,
  feeds,
  view,
  kv,
  tech,
  picked,
  select,
}: {
  map: MapView;
  grid: Grid;
  solid: { current: Solid["current"] };
  at: number;
  /** Showing the latest readings rather than a replay. */
  live: boolean;
  feeds: Feeds;
  view: Layers;
  kv: number;
  tech: string;
  picked?: string;
  select: (f: Feature) => void;
}) {
  const [world, setWorld] = useState<World>();
  const [status, setStatus] = useState<"loading" | "ready" | "flat" | "failed">(
    "loading",
  );
  const [open, setOpen] = useState(false);
  const [close, setClose] = useState(false);
  const [rain, setRain] = useState(
    () => new URLSearchParams(location.search).get("rain") === "1",
  );
  const [clearance, setClearance] = useState(2000);
  const radar = useRain(map, rain && !!world, clearance);
  useEffect(() => {
    const url = new URL(location.href);
    if (rain) url.searchParams.set("rain", "1");
    else url.searchParams.delete("rain");
    history.replaceState(history.state, "", url);
  }, [rain]);
  const [real, setReal] = useState<"none" | "loading" | "ready">("none");
  const label = useRef<HTMLDivElement>(null);
  const scenes = useMemo(() => stops(grid), [grid]);

  useEffect(() => {
    let current: World | undefined,
      stopped = false;
    Promise.all([
      import("./world.ts"),
      loadElevation(`${base}assets/elevation-${region}.png`, scene),
    ])
      .then(([{ World }, elevation]) => {
        if (stopped) return;
        current = new World(
          map,
          grid,
          elevation,
          calm(),
          bounds(scene),
          oldest,
        );
        solid.current = (p) => current!.pick(p);
        if (elevation) setClearance(elevation.top() * relief + 1500);
        setWorld(current);
        setStatus(elevation ? "ready" : "flat");
        overview(map);
        void dress(current);
      })
      .catch(() => {
        if (!stopped) setStatus("failed");
      });
    /** Ground imagery first, then mapped equipment and the sharper sites. */
    async function dress(world: World) {
      const assets = base + "assets/";
      const files = await loadManifest<Manifest>(assets, region);
      if (!files || stopped) return;
      setReal("loading");
      try {
        const ground = await loadTiles(assets, files.ground);
        if (stopped) return;
        world.addPhoto("photo", ground, 4, scene.ground);
        const [structures, detail] = await Promise.all([
          loadStructures(assets, files.structures, region),
          loadTiles(assets, files.detail),
        ]);
        if (stopped) return;
        world.addStructures(structures);
        world.addPhoto("photo-sites", detail, 14, 14);
        setReal("ready");
      } catch {
        // Keep whatever already arrived.
        if (!stopped) setReal("none");
      }
    }
    return () => {
      stopped = true;
      solid.current = null;
      if (!current) return;
      current.dispose();
      if (map.style) fit(map);
    };
  }, [map, grid, solid]);

  // The sun keeps real time until an earlier interval is chosen.
  const now = useClock(live);
  const time = at || now;
  const daylight = live ? now : time;
  useEffect(() => world?.shine(daylight), [world, daylight]);
  useEffect(() => {
    world?.update({ at: time, feeds, view, kv, tech, ref: picked });
  }, [world, time, feeds, view, kv, tech, picked]);

  useEffect(() => {
    const move = (e: MapMouseEvent) => {
      const el = label.current;
      if (!el) return;
      const f = world?.pick(e.point);
      el.hidden = !f;
      if (!f) return;
      el.textContent = `${f.properties!.name} · ${display(f.properties!.mw)} MW`;
      el.style.transform = `translate(${e.point.x + 14}px, ${e.point.y - 30}px)`;
    };
    // Distant city labels would float in the sky at street level.
    const zoom = () => {
      const near = map.getZoom() >= 12.6;
      setClose(near);
      map.getContainer().classList.toggle("scene-close", near);
    };
    zoom();
    map.on("mousemove", move);
    map.on("zoomend", zoom);
    return () => {
      map.off("mousemove", move);
      map.off("zoomend", zoom);
      map.getContainer().classList.remove("scene-close");
    };
  }, [map, world]);

  // A stop chosen while the equipment loads is worth a second look after it.
  const early = useRef<{ stop: Stop; picked?: string }>(null);
  const visit = (stop: Stop) => {
    if (!world) return;
    let shown = stop.go(map, world) ?? undefined;
    if (innerWidth <= 1050) shown = undefined;
    if (shown) select(shown);
    early.current =
      real === "ready"
        ? null
        : { stop, picked: shown ? shown.properties!.ref : picked };
  };
  useEffect(() => {
    const moved = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) early.current = null;
    };
    map.on("movestart", moved);
    return () => void map.off("movestart", moved);
  }, [map]);
  useEffect(() => {
    const last = early.current;
    if (real !== "ready" || !last) return;
    if (last.picked === picked) visit(last.stop);
    early.current = null;
  }, [real]);

  const percent = (column: number) => {
    const s = share(feeds.fuel?.series, time, column, oldest);
    return s == null ? "no reading" : Math.round(s * 100) + "% of loaded peak";
  };
  return (
    <>
      <div ref={label} className="scene-label" hidden />
      <section className="scene panel" aria-label="3D view">
        <div className="scene-stops">
          {scenes.map((s) => (
            <button key={s.name} disabled={!world} onClick={() => visit(s)}>
              {s.name}
            </button>
          ))}
          <button
            className="scene-key"
            aria-pressed={rain}
            disabled={!world}
            onClick={() => setRain(!rain)}
          >
            Radar
          </button>
          <button
            className="scene-tail"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            Key
          </button>
        </div>
        {status !== "ready" && (
          <p role="status">
            {
              {
                loading: `Raising ${profile.name}…`,
                flat: "Terrain is not prepared here. Showing 3D on flat ground.",
                failed: "3D could not start. Turn it off to keep exploring.",
              }[status]
            }
          </p>
        )}
        {status === "ready" && real === "loading" && (
          <p role="status">Loading satellite ground and mapped equipment…</p>
        )}
        {rain && world && (
          <p role="status">
            {radar.latest
              ? `Radar · ${ct(radar.latest.at)}. ${
                  !unreported && Math.abs(time - radar.latest.at) > 2 * oldest
                    ? "It shows the latest scan, not the replay time. "
                    : ""
                }Height shows echo strength, not storm altitude.${close ? " Zoom out to see it." : ""}`
              : radar.busy
                ? "Loading radar…"
                : "Radar unavailable"}
          </p>
        )}
        {open &&
          (close ? (
            real === "ready" ? (
              <p>
                Towers, turbines, solar rows, substation yards and large plant
                buildings stand where they are mapped. Untagged shapes and
                heights, wires, yard equipment, stacks and domes are typical,
                not surveyed. Sites with nothing mapped get an illustrative
                layout. The ground is 2021 satellite imagery, so newer sites may
                look empty. Shadows follow the sun. Terrain is raised 3×. No
                live line flow is shown.
              </p>
            ) : (
              <p>
                Structures stand on points mapped in OpenStreetMap. Their shape,
                height and wires are typical for the voltage. Plant and
                substation models are illustrative, not site plans. No live line
                flow is shown.
              </p>
            )
          ) : (
            <>
              <ul>
                {Object.values(kinds).map((k) => (
                  <li key={k.name}>
                    <i style={{ background: k.color }} />
                    {k.name}
                  </li>
                ))}
              </ul>
              <p>
                Column height is nameplate MW.{" "}
                {hourly ? "" : "Beam height is the RT price. "}
                {unreported
                  ? "No output is reported here, so brightness has no meaning. "
                  : `Brightness follows ${market}-wide output, not each plant: wind ${percent(0)}, solar ${percent(1)}. `}
                {live ? "The sun is where it is now, " : "Sun at "}
                {ct(daylight)}. Terrain is raised 3×.
              </p>
            </>
          ))}
      </section>
    </>
  );
}
