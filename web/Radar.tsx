import { useEffect, useState, useMemo } from "react";
import { Pause, Play, RadioTower } from "lucide-react";
import { Impact } from "./Impact.tsx";
import type { Map as MapView, CanvasSource, GeoJSONSource } from "maplibre-gl";
import type { Grid } from "./model.ts";
import {
  width,
  height,
  step,
  pool,
  farms,
  outlook,
  exposure,
  type Frame,
  type Hit,
} from "./radar.ts";

const base = import.meta.env.BASE_URL;
const stamp = (t: number) => new Date(t).toISOString().slice(11, 16) + " UTC";
const palette = [
  "#497ade",
  "#209cdd",
  "#18c1bd",
  "#41dc7a",
  "#92e152",
  "#f6e445",
  "#ff9a32",
  "#ff6236",
  "#ed2c57",
  "#ff6ec7",
  "#d888ff",
  "#ffffff",
];
const rgb = palette.map((c) => parseInt(c.slice(1), 16));

// Project the geographic raster by row into the map's Web Mercator canvas.
function paint(canvas: HTMLCanvasElement, cells: Uint8Array) {
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  const merc = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180));
  const top = merc(50.005),
    bottom = merc(24.005);
  for (let y = 0; y < canvas.height; y++) {
    const lat =
      (Math.atan(
        Math.sinh(top + ((bottom - top) * (y + 0.5)) / canvas.height),
      ) *
        180) /
      Math.PI;
    const row = Math.min(height - 1, Math.floor((50.005 - lat) * 25)) * width;
    for (let x = 0; x < width; x++) {
      const v = cells[row + x];
      if (v < 8) continue;
      const color = rgb[Math.min(v - 8, rgb.length - 1)],
        i = 4 * (width * y + x);
      img.data[i] = color >> 16;
      img.data[i + 1] = (color >> 8) & 255;
      img.data[i + 2] = color & 255;
      img.data[i + 3] = v < 10 ? 120 : v < 13 ? 174 : 230;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function useFrames(enabled: boolean) {
  const [frames, setFrames] = useState<Frame[]>([]);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    if (!enabled) {
      setFrames([]);
      setBusy(true);
      return;
    }
    const control = new AbortController();
    const cache = new Map<number, Frame>();
    let timer = 0;
    async function refresh() {
      if (document.hidden) {
        timer = window.setTimeout(refresh, 30000);
        return;
      }
      const end = Math.floor((Date.now() - 60000) / step) * step;
      for (const key of cache.keys())
        if (key < end - 12 * step) cache.delete(key);
      const queue = Array.from({ length: 13 }, (_, i) => end - i * step).filter(
        (t) => !cache.has(t),
      );
      const publish = () =>
        setFrames([...cache.values()].sort((a, b) => a.at - b.at));
      async function worker() {
        while (queue.length && !control.signal.aborted) {
          const at = queue.shift()!;
          try {
            const res = await fetch(base + "api/weather/radar/" + at / 1000, {
              signal: AbortSignal.any([
                control.signal,
                AbortSignal.timeout(12000),
              ]),
            });
            if (!res.ok) continue;
            const raw = new Uint8Array(await res.arrayBuffer());
            if (control.signal.aborted) return;
            cache.set(at, { at, cells: pool(raw) });
            if (cache.size <= 3) publish();
          } catch {
            /* Skip missing or malformed scans. Never manufacture a frame. */
          }
        }
      }
      await Promise.all([worker(), worker()]);
      if (control.signal.aborted) return;
      publish();
      setBusy(false);
      timer = window.setTimeout(
        refresh,
        cache.has(end)
          ? Math.max(30000, end + step + 60000 - Date.now())
          : 90000,
      );
    }
    void refresh();
    return () => {
      control.abort();
      clearTimeout(timer);
    };
  }, [enabled]);
  return { frames, busy };
}

function useOverlay(
  map: MapView | undefined,
  enabled: boolean,
  frame: Frame | undefined,
  hits: Hit[],
) {
  useEffect(() => {
    if (!map || !enabled) return;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = 840;
    map.addSource("echo", {
      type: "canvas",
      canvas,
      animate: false,
      coordinates: [
        [-126.005, 50.005],
        [-66.005, 50.005],
        [-66.005, 24.005],
        [-126.005, 24.005],
      ],
    });
    map.addLayer(
      {
        id: "echo",
        type: "raster",
        source: "echo",
        paint: { "raster-fade-duration": 0, "raster-resampling": "nearest" },
      },
      "borders",
    );
    for (const id of ["tracks", "exposure"])
      map.addSource(id, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
    map.addLayer({
      id: "tracks",
      type: "line",
      source: "tracks",
      paint: {
        "line-color": "#ffe185",
        "line-width": 2,
        "line-dasharray": [2, 2],
      },
    });
    map.addLayer({
      id: "exposure",
      type: "circle",
      source: "exposure",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 4, 7, 8],
        "circle-color": [
          "case",
          ["==", ["get", "minutes"], 0],
          "#ff607d",
          "#ffd263",
        ],
        "circle-stroke-color": "#230e20",
        "circle-stroke-width": 1.5,
      },
    });
    return () => {
      if (!map.getStyle()) return;
      for (const id of ["exposure", "tracks", "echo"]) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
    };
  }, [enabled, map]);
  useEffect(() => {
    if (!map || !enabled) return;
    const source = map.getSource<CanvasSource>("echo")!;
    const c = source.getCanvas();
    if (frame) paint(c, frame.cells);
    else c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    source.play();
    source.pause();
  }, [enabled, map, frame]);
  useEffect(() => {
    if (!map || !enabled) return;
    map.getSource<GeoJSONSource>("exposure")!.setData({
      type: "FeatureCollection",
      features: hits.map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.lon, p.lat] },
        properties: { ref: p.ref, minutes: p.minutes },
      })),
    });
    map.getSource<GeoJSONSource>("tracks")!.setData({
      type: "FeatureCollection",
      features: hits
        .filter((p) => p.minutes)
        .map((p) => ({
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [
              [
                ((p.origin % width) + 0.5) / 25 - 126.005,
                50.005 - (Math.floor(p.origin / width) + 0.5) / 25,
              ],
              [p.lon, p.lat],
            ],
          },
          properties: {},
        })),
    });
  }, [enabled, map, hits]);
}

export function useRadar(
  enabled: boolean,
  map: MapView | undefined,
  grid: Grid | undefined,
  visible: string[],
  focusSolar: boolean,
) {
  const { frames, busy } = useFrames(enabled);
  const [playing, play] = useState(false),
    [at, seek] = useState<number>(),
    [sun, sunOnly] = useState(false);
  const [clock, tick] = useState(Date.now);
  const latest = frames.at(-1),
    frame = frames.find((f) => f.at === at) ?? latest;
  const live = () => {
    seek(undefined);
    play(false);
  };
  useEffect(() => {
    if (!enabled) {
      play(false);
      seek(undefined);
      return;
    }
    tick(Date.now());
    const timer = window.setInterval(() => tick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [enabled]);
  useEffect(() => {
    if (!playing || !frame || frames.length < 2) return;
    const timer = window.setTimeout(
      () => seek(frames[(frames.indexOf(frame) + 1) % frames.length].at),
      frame === latest ? 1300 : 550,
    );
    return () => clearTimeout(timer);
  }, [playing, frame, frames, latest]);
  const sites = useMemo(
    () => (enabled && grid ? farms(grid) : []),
    [grid, enabled],
  );
  const selected = useMemo(
    () => sites.filter((s) => visible.includes(s.region)),
    [sites, visible],
  );
  const expired = !!latest && clock - latest.at > 900000;
  const path = useMemo(
    () => (focusSolar ? outlook(frames, Date.now()) : null),
    [frames, expired, focusSolar],
  );
  const windowStart = Math.floor(clock / step) * step;
  const hits = useMemo(
    () => (latest ? exposure(selected, latest, path, sun, windowStart) : []),
    [selected, latest, path, sun, windowStart],
  );
  const replay = playing || frame !== latest;
  const displayed = useMemo(
    () =>
      !focusSolar
        ? []
        : frame && replay
          ? exposure(selected, frame, null, sun)
          : hits,
    [frame, replay, selected, sun, hits, focusSolar],
  );
  useOverlay(map, enabled, frame, displayed);
  return {
    sites,
    selected,
    hits,
    displayed,
    frame,
    frames,
    busy,
    expired,
    playing,
    play,
    seek,
    sun,
    sunOnly,
    live,
    latest,
    path,
    replay,
  };
}

type Radar = ReturnType<typeof useRadar>;
export function when(h: Hit, at: number) {
  return (
    (h.minutes
      ? "Possible by " + stamp(at + h.minutes * 60000)
      : "≥35 dBZ at " + stamp(at)) +
    " · " +
    (h.day ? "Daylight" : "Low sun / night")
  );
}
function summary(hits: Hit[]) {
  const mw = hits.reduce((s, p) => s + p.solarMW, 0);
  return (
    <>
      <strong>{hits.length}</strong>
      <small>
        {mw.toLocaleString("en-US", { maximumFractionDigits: 1 })} MW
      </small>
    </>
  );
}
export function Watch({ r, focus }: { r: Radar; focus: (h: Hit) => void }) {
  const at = r.latest?.at ?? 0;
  const now = r.hits.filter((h) => !h.minutes),
    next = r.hits.filter((h) => h.minutes);
  return (
    <section className="watch">
      <strong>
        <RadioTower /> Solar exposure
      </strong>
      <small>
        {r.latest
          ? (r.expired ? "Delayed" : "Latest") +
            " · " +
            stamp(r.latest.at) +
            " · " +
            r.selected.length.toLocaleString() +
            " sites"
          : r.busy
            ? "Loading radar…"
            : "Radar unavailable"}
      </small>
      {r.latest && !!r.sites.length && (
        <>
          <div className="watch-count">
            <div>
              <span>Under echo</span>
              {summary(now)}
            </div>
            <div>
              <span>In path · 30m</span>
              {r.path?.tracked ? summary(next) : <strong>—</strong>}
            </div>
          </div>
          <small>
            {r.hits.filter((h) => h.day).length} in daylight · Solar nameplate
            only. Generation and outages are unknown.
          </small>
          <Impact radar={r} />
          <label className="us-check">
            <input
              type="checkbox"
              checked={r.sun}
              onChange={(e) => r.sunOnly(e.target.checked)}
            />
            Daylight exposure only
          </label>
          {!r.path?.tracked && (
            <small>
              {r.expired
                ? "Scan too old to project."
                : "Insufficient motion for a projection."}
            </small>
          )}
          {r.hits.length > 0 && (
            <div className="watch-sites">
              <small>Solar site · Capacity · By (UTC)</small>
              {[...next, ...now].map((h) => (
                <button
                  key={h.ref}
                  onClick={() => focus(h)}
                  title={h.name + " · " + when(h, at)}
                >
                  <span>{h.name}</span>
                  <small>{h.solarMW} MW</small>
                  <b>
                    {h.minutes
                      ? stamp(at + h.minutes * 60000).slice(0, 5)
                      : "Scan"}
                  </b>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {r.latest && !r.sites.length && (
        <small>Solar inventory missing. Rebuild the national map.</small>
      )}
      <details>
        <summary>How to read this</summary>
        <small>
          Pink marks solar sites in cells with ≥35 dBZ. Gold shows possible
          arrivals within 30 minutes of the latest scan using local echo motion.
          Dashed lines connect each projected site to its source cell. During
          playback only pink markers follow the scan. The list stays on the
          latest scan. Daylight requires sun elevation above 5°. Missing returns
          can hide storms. For warnings see{" "}
          <a href="https://weather.gov/">NWS</a>.
        </small>
      </details>
    </section>
  );
}

export function RadarBar({ r }: { r: Radar }) {
  const i = r.frame ? r.frames.indexOf(r.frame) : 0;
  return (
    <div className="us-slider panel radar-bar">
      <div>
        <time>
          {r.frame
            ? (r.replay ? "Replay" : r.expired ? "Delayed" : "Latest") +
              " · " +
              stamp(r.frame.at)
            : r.busy
              ? "Loading radar…"
              : "Radar unavailable"}
        </time>
        <span>
          5{" "}
          <i
            style={{
              background: "linear-gradient(to right," + palette.join(",") + ")",
            }}
          />{" "}
          60+ dBZ
        </span>
      </div>
      <div>
        <button
          aria-label={r.playing ? "Pause radar" : "Play radar loop"}
          disabled={r.frames.length < 2}
          onClick={() => r.play(!r.playing)}
        >
          {r.playing ? <Pause /> : <Play />}
        </button>
        <input
          type="range"
          min={0}
          max={Math.max(0, r.frames.length - 1)}
          value={i}
          disabled={r.frames.length < 2}
          aria-label="Radar scan"
          aria-valuetext={r.frame ? stamp(r.frame.at) : undefined}
          onChange={(e) => {
            r.play(false);
            r.seek(r.frames[e.target.valueAsNumber].at);
          }}
        />
        <small>{r.frames.length} scans</small>
        <button onClick={r.live}>Latest</button>
      </div>
    </div>
  );
}
