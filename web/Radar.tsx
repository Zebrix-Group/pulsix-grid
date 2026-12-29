import { useEffect, useRef, useState, useMemo } from "react";
import { Pause, Play, RadioTower } from "lucide-react";
import { Impact } from "./Impact.tsx";
import type { Map as MapView, GeoJSONSource } from "maplibre-gl";
import type { Grid } from "./model.ts";
import {
  width,
  step,
  farms,
  outlook,
  exposure,
  type Frame,
  type Hit,
} from "./radar.ts";
import { RadarLayer, stops } from "./radarLayer.ts";
import type { AreaId } from "./radarScan.ts";

const base = import.meta.env.BASE_URL;
const stamp = (t: number) => new Date(t).toISOString().slice(11, 16) + " UTC";
const legend = stops
  .map(([dbz, color]) => color + " " + ((dbz - 5) / 75) * 100 + "%")
  .join(",");

/** Decode scans in turn on one background thread. */
function decoder(area: AreaId) {
  const worker = new Worker(new URL("./radarWorker.ts", import.meta.url), {
    type: "module",
  });
  const waiting = new Map<number, (frame: Frame | null) => void>();
  let id = 0;
  worker.onmessage = ({ data }: MessageEvent<[number, Frame | null]>) => {
    waiting.get(data[0])?.(data[1]);
    waiting.delete(data[0]);
  };
  worker.onerror = () => {
    for (const done of waiting.values()) done(null);
    waiting.clear();
  };
  return {
    decode: (body: ArrayBuffer) =>
      new Promise<Frame | null>((done) => {
        waiting.set(++id, done);
        worker.postMessage([id, body, area], [body]);
      }),
    stop: () => worker.terminate(),
  };
}

export function useFrames(
  enabled: boolean,
  count = 13,
  area: AreaId = "conus",
) {
  const [frames, setFrames] = useState<Frame[]>([]);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    if (!enabled) {
      setFrames([]);
      setBusy(true);
      return;
    }
    const path =
      base + "api/weather/radar/" + (area === "conus" ? "" : area + "/");
    const control = new AbortController();
    const cache = new Map<number, Frame>();
    const { decode, stop } = decoder(area);
    let timer = 0;
    async function refresh() {
      if (document.hidden) {
        timer = window.setTimeout(refresh, 30000);
        return;
      }
      const end = Math.floor((Date.now() - 60000) / step) * step;
      for (const key of cache.keys())
        if (key < end - 12 * step) cache.delete(key);
      const queue = Array.from(
        { length: count },
        (_, i) => end - i * step,
      ).filter((t) => !cache.has(t));
      const publish = () =>
        setFrames([...cache.values()].sort((a, b) => a.at - b.at));
      async function worker() {
        while (queue.length && !control.signal.aborted) {
          const at = queue.shift()!;
          try {
            const res = await fetch(path + at / 1000, {
              signal: AbortSignal.any([
                control.signal,
                AbortSignal.timeout(25000),
              ]),
            });
            if (!res.ok) continue;
            const scan = await decode(await res.arrayBuffer());
            if (control.signal.aborted) return;
            if (scan) cache.set(at, scan);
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
      stop();
      clearTimeout(timer);
    };
  }, [enabled, count, area]);
  return { frames, busy };
}

/** Scans of one state beyond the Lower 48, kept beside the main ones. */
function useBeyond(
  map: MapView | undefined,
  enabled: boolean,
  area: AreaId,
  /** The time on show. Without one, the latest scan. */
  at: number | undefined,
  raised: boolean,
) {
  const { frames } = useFrames(enabled, 13, area);
  // Scans are two minutes apart, and either area can fall back by one.
  const frame =
    at === undefined
      ? frames.at(-1)
      : frames.find((f) => Math.abs(f.at - at) <= 240000);
  const layer = useRef<RadarLayer>(null);
  useEffect(() => {
    if (!map || !enabled) return;
    const echo = new RadarLayer(
      matchMedia("(prefers-reduced-motion: reduce)").matches,
      raised ? { pixels: 34 } : undefined,
      area,
    );
    layer.current = echo;
    map.addLayer(echo, raised ? undefined : "borders");
    return () => {
      if (map.getStyle() && map.getLayer(echo.id)) map.removeLayer(echo.id);
    };
  }, [enabled, map, raised, area]);
  useEffect(() => {
    if (map && enabled) layer.current?.show(frame);
  }, [enabled, map, frame, raised, area]);
}

function useOverlay(
  map: MapView | undefined,
  enabled: boolean,
  frame: Frame | undefined,
  hits: Hit[],
  raised: boolean,
) {
  const layer = useRef<RadarLayer>(null);
  useEffect(() => {
    if (!map || !enabled) return;
    const echo = new RadarLayer(
      matchMedia("(prefers-reduced-motion: reduce)").matches,
      raised ? { pixels: 34 } : undefined,
    );
    layer.current = echo;
    map.addLayer(echo, raised ? undefined : "borders");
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
  }, [enabled, map, raised]);
  useEffect(() => {
    if (!map || !enabled) return;
    layer.current?.show(frame);
  }, [enabled, map, frame, raised]);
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
                ((p.origin % width) + 0.5) / 25 - 126,
                50 - (Math.floor(p.origin / width) + 0.5) / 25,
              ],
              [p.lon, p.lat],
            ],
          },
          properties: {},
        })),
    });
  }, [enabled, map, hits, raised]);
}

export function useRadar(
  enabled: boolean,
  map: MapView | undefined,
  grid: Grid | undefined,
  visible: string[],
  focusSolar: boolean,
  raised = false,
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
  useOverlay(map, enabled, frame, displayed, raised);
  useBeyond(map, enabled, "alaska", frame?.at, raised);
  useBeyond(map, enabled, "hawaii", frame?.at, raised);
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
              background: "linear-gradient(to right," + legend + ")",
            }}
          />{" "}
          80 dBZ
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
