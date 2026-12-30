import { useEffect, useRef, useState, type RefObject } from "react";
import type { Feature, Position } from "geojson";
import type { Reason } from "./basic.ts";
import { AlertCircle, RotateCw, X } from "lucide-react";
import { profile, region } from "./region.ts";
import type { Grid, Twin } from "./model.ts";
import type { Layers } from "./map.ts";
import {
  project,
  fitBasic,
  frame,
  paths,
  zoomBasic,
  resizeBasic,
  voltageColor,
  segmentDistance,
  type Camera,
  type XY,
} from "./basic.ts";
import "./basic.css";

type Actions = {
  zoom: (by: number) => void;
  fit: () => void;
  focus: (at: Position) => void;
};

export function useBasicMap() {
  const [reason, setReason] = useState<Reason | undefined>(() =>
    new URLSearchParams(location.search).get("basic") === "1"
      ? "manual"
      : undefined,
  );
  const actions = useRef<Actions | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const [compact, setCompact] = useState(false);
  function fallback(why: Reason) {
    setCompact(false);
    setReason(why);
  }
  function retry() {
    help.current?.close();
    const url = new URL(location.href);
    url.searchParams.delete("basic");
    history.replaceState(history.state, "", url);
    setReason(undefined);
  }
  const notice = reason && (
    <>
      <div className="basic-banner">
        <AlertCircle size={16} aria-hidden />
        <span role="status">
          <strong>Basic map</strong>
          {!compact && (
            <span>
              {reason === "lost"
                ? " · Graphics connection lost"
                : reason === "manual"
                  ? " · 3D is off"
                  : " · Advanced graphics unavailable"}
            </span>
          )}
        </span>
        <button onClick={() => help.current?.showModal()}>Enable 3D</button>
        {!compact && (
          <button
            aria-label="Minimize graphics notice"
            onClick={() => setCompact(true)}
          >
            <X size={16} />
          </button>
        )}
      </div>
      <dialog
        className="basic-help"
        ref={help}
        aria-labelledby="graphics-title"
      >
        <button
          aria-label="Close graphics help"
          onClick={() => help.current?.close()}
        >
          <X size={20} />
        </button>
        <h2 id="graphics-title">Restore the full map</h2>
        <p>
          {reason === "manual"
            ? "You opened the basic view."
            : "The full map couldn’t start or lost its graphics connection."}{" "}
          Both the globe and the detailed flat map use WebGL 2.
        </p>
        <p>
          Keep exploring plants and transmission lines here. Terrain, radar,
          utility overlays and address tracing require the full map.
        </p>
        <strong>In Chrome or Edge on a computer</strong>
        <ol>
          <li>
            Open the browser menu and choose <b>Settings</b>.
          </li>
          <li>
            Search for <b>graphics acceleration</b>. Turn on{" "}
            <b>Use graphics acceleration when available</b>.
          </li>
          <li>Save your work and relaunch the browser. Reopen this map.</li>
        </ol>
        <p>
          If it’s already on, try restarting your browser or using a different
          one.{" "}
          <a
            href="https://get.webgl.org/webgl2/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Test WebGL 2
          </a>
        </p>
        <div>
          <button onClick={() => help.current?.close()}>Keep basic map</button>
          <button className="basic-retry" onClick={retry}>
            <RotateCw size={15} />
            Retry full map
          </button>
        </div>
      </dialog>
    </>
  );
  return {
    basic: !!reason,
    actions,
    notice,
    fallback,
    showHelp: () => help.current?.showModal(),
  };
}

type Options = {
  grid: Grid;
  actions: RefObject<Actions | null>;
  layers: Partial<Layers>;
  kv?: number;
  tech?: string;
  twins?: Twin[];
  regions?: string[];
  colors?: Record<string, string>;
  labels?: Record<string, XY>;
  selected?: string;
  select: (layer: string, props: Record<string, any>) => void;
};
type Dot = { x: number; y: number; layer: string; p: Record<string, any> };
type Stroke = {
  path: Path2D;
  points: XY[];
  west: number;
  east: number;
  top: number;
  bottom: number;
  kv: number;
  p: Feature["properties"];
};
const national = region === "national";
function prepare(grid: Grid) {
  const shapes = (key: string) => {
    const path = new Path2D();
    for (const feature of grid.layers[key] ?? [])
      for (const coords of paths(feature)) {
        coords.forEach((ll, i) => {
          const [x, y] = project(ll);
          if (i === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        });
      }
    return path;
  };
  // National lines are a single multi-line feature without selectable IDs.
  // Batch regional paths by voltage for overview zooms, retaining individual
  // geometry for precise hit testing and viewport culling at street scale.
  const batches = new Map<number, Path2D>();
  if (national) batches.set(0, shapes("lines"));
  const strokes: Stroke[] = [];
  if (!national)
    for (const f of grid.layers.lines)
      for (const line of paths(f)) {
        const points = line.map(project);
        const path = new Path2D();
        let west = Infinity,
          east = -Infinity,
          top = Infinity,
          bottom = -Infinity;
        points.forEach(([x, y], i) => {
          if (i === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
          west = Math.min(x, west);
          east = Math.max(x, east);
          top = Math.min(y, top);
          bottom = Math.max(y, bottom);
        });
        const kv = Number(f.properties?.kv) || 0;
        if (!batches.has(kv)) batches.set(kv, new Path2D());
        batches.get(kv)!.addPath(path);
        strokes.push({
          path,
          points,
          west,
          east,
          top,
          bottom,
          kv,
          p: f.properties,
        });
      }
  const dots: Dot[] = [];
  for (const layer of ["stations", "plants"])
    for (const f of grid.layers[layer] ?? []) {
      if (f.geometry.type !== "Point" || !f.properties) continue;
      const [x, y] = project(f.geometry.coordinates);
      dots.push({ x, y, layer, p: f.properties });
    }
  return {
    land: shapes("land"),
    borders: shapes("borders"),
    counties: shapes("counties"),
    strokes,
    batches,
    dots,
  };
}

export function BasicMap(options: Options) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(options);
  const refresh = useRef<() => void>(() => {});
  const { grid, actions } = options;
  useEffect(() => {
    latest.current = options;
  });
  useEffect(
    () => refresh.current(),
    [
      options.layers.lines,
      options.layers.counties,
      options.layers.plants,
      options.layers.stations,
      options.layers.twins,
      options.tech,
      options.kv,
      options.twins,
      options.selected,
      options.regions,
      options.labels,
      options.colors,
    ],
  );
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const data = prepare(grid);
    const bounds = national
      ? [
          [-125, 24],
          [-66, 50],
        ]
      : profile.bounds;
    let w = 0,
      h = 0,
      dpr = 1,
      base = 1,
      cam: Camera,
      raf = 0;
    let hits: Dot[] = [],
      lines: Stroke[] = [];
    const request = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    refresh.current = request;
    const middle = (): XY => {
      const f = frame(w, h, national);
      return [f.left + f.width / 2, f.top + f.height / 2];
    };
    function fit() {
      cam = fitBasic(bounds, frame(w, h, national));
      base = cam.scale;
      request();
    }
    function zoom(by: number, at = middle()) {
      cam = zoomBasic(cam, at, by, base);
      request();
    }
    function focus(at: Position) {
      const [x, y] = project(at),
        [cx, cy] = middle();
      const scale = Math.max(cam.scale, base * 12);
      cam = { scale, x: cx - x * scale, y: cy - y * scale };
      request();
    }
    actions.current = { zoom, fit, focus };
    const resize = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      const density = Math.min(devicePixelRatio || 1, 1.5);
      if (w === el.clientWidth && h === el.clientHeight && dpr === density)
        return;
      const before = middle();
      const initial = !w || !h;
      w = el.clientWidth;
      h = el.clientHeight;
      dpr = density;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      if (initial) return fit();
      // Toolbars, browser zoom and orientation changes resize the canvas.
      // Keep the same location centered and retain zoom relative to fit.
      const after = middle();
      const next = fitBasic(bounds, frame(w, h, national)).scale;
      cam = resizeBasic(cam, before, after, next / base);
      base = next;
      request();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    function draw() {
      raf = 0;
      if (!cam) return;
      const c = ctx!;
      const {
        layers,
        kv = 0,
        tech,
        twins,
        regions,
        colors,
        labels,
        selected,
      } = latest.current;
      const { x, y, scale: s } = cam;
      const ratio = s / base;
      el.setAttribute(
        "aria-description",
        "Zoom " + Math.round(100 * ratio) + "% of fitted view",
      );
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#07131b";
      c.fillRect(0, 0, w, h);
      c.save();
      c.translate(x, y);
      c.scale(s, s);
      c.fillStyle = "#10251e";
      c.fill(data.land, "evenodd");
      c.lineWidth = 1 / s;
      c.strokeStyle = "#517064";
      c.stroke(data.borders);
      if (layers.counties) {
        c.lineWidth = 0.65 / s;
        c.strokeStyle = "#315046";
        c.stroke(data.counties);
      }
      lines = [];
      hits = [];
      if (layers.lines) {
        const stroke = (path: Path2D, voltage: number, highlight = false) => {
          const major = !national && voltage >= 345;
          c.strokeStyle = highlight
            ? "#fff"
            : national
              ? "#76dcb9"
              : voltageColor(voltage);
          c.globalAlpha = highlight ? 1 : major ? 0.78 : national ? 0.36 : 0.55;
          c.lineWidth = (highlight ? 3 : major ? 1.2 : 0.75) / s;
          c.stroke(path);
        };
        const batch = national || ratio < 4;
        if (batch)
          for (const [voltage, path] of data.batches)
            if (voltage >= kv) stroke(path, voltage);
        for (const line of data.strokes) {
          if (
            line.kv < kv ||
            line.west * s + x > w ||
            line.east * s + x < 0 ||
            line.top * s + y > h ||
            line.bottom * s + y < 0
          )
            continue;
          const highlight = !!selected && String(line.p?.ref) === selected;
          if (!batch || highlight) stroke(line.path, line.kv, highlight);
          lines.push(line);
        }
      }
      c.restore();
      function dot(d: Dot) {
        const { p, layer } = d;
        const plant = layer === "plants",
          twin = layer === "twins";
        if (
          !layers[layer as keyof Layers] ||
          (regions && !regions.includes(p.region)) ||
          (plant && tech && !p.tech?.includes(tech))
        )
          return;
        const px = d.x * s + x,
          py = d.y * s + y;
        if (px < -8 || px > w + 8 || py < -8 || py > h + 8) return;
        const highlight = !!selected && String(p.ref) === selected;
        const radius = twin
          ? 6
          : plant
            ? Math.min(
                national ? 3.8 : 6,
                (national ? 0.9 : 1.8) +
                  Math.sqrt(p.mw || 0) / 16 +
                  Math.log2(Math.max(1, ratio)) * 0.4,
              )
            : ratio > 3
              ? 2.5
              : 1;
        c.fillStyle = twin
          ? "#26ff9c"
          : plant
            ? (colors?.[p.region] ?? (national ? "#adbfce" : "#ffb421"))
            : "#ceeaff";
        c.globalAlpha = highlight || twin ? 1 : plant ? 0.86 : 0.68;
        c.beginPath();
        c.arc(px, py, radius, 0, Math.PI * 2);
        c.fill();
        if (highlight || twin || radius > 2) {
          c.strokeStyle = highlight ? "#fff" : "#061913";
          c.lineWidth = highlight ? 2 : 1;
          c.stroke();
        }
        hits.push({ ...d, x: px, y: py });
      }
      for (const d of data.dots) dot(d);
      for (const t of twins ?? []) {
        const [lon, lat] = project(t.origin);
        dot({
          x: lon,
          y: lat,
          layer: "twins",
          p: { ref: t.key, name: t.name },
        });
      }
      c.globalAlpha = 1;
      c.lineJoin = "round";
      c.textAlign = "center";
      c.font = "bold 12px system-ui";
      c.lineWidth = 4;
      c.strokeStyle = "#07131b";
      c.fillStyle = "#eff7f3";
      const placed: XY[] = [];
      for (const [name, ll] of Object.entries(labels ?? {})) {
        const [lon, lat] = project(ll);
        const px = lon * s + x,
          py = lat * s + y;
        if (
          placed.some(
            ([a, b]) => Math.abs(a - px) < 88 && Math.abs(b - py) < 20,
          )
        )
          continue;
        placed.push([px, py]);
        c.strokeText(name, px, py);
        c.fillText(name, px, py);
      }
    }
    function pick([x, y]: XY) {
      let best = 11,
        hit: Dot | undefined;
      for (const d of hits) {
        const distance = Math.hypot(d.x - x, d.y - y);
        if (distance <= best) {
          best = distance;
          hit = d;
        }
      }
      if (hit) return latest.current.select(hit.layer, hit.p);
      const { scale: s } = cam;
      const at: XY = [(x - cam.x) / s, (y - cam.y) / s];
      let line: Stroke | undefined;
      best = 5 / s;
      for (const l of lines) {
        if (
          at[0] < l.west - best ||
          at[0] > l.east + best ||
          at[1] < l.top - best ||
          at[1] > l.bottom + best
        )
          continue;
        for (let i = 1; i < l.points.length; i++) {
          const d = segmentDistance(at, l.points[i - 1], l.points[i]);
          if (d < best) {
            best = d;
            line = l;
          }
        }
      }
      latest.current.select(line ? "lines" : "", line?.p ?? {});
    }
    const point = (e: MouseEvent): XY => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const pointers = new Map<number, XY>();
    let tap: XY | undefined;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, point(e));
      tap = pointers.size === 1 ? point(e) : undefined;
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const next = point(e);
      const second = Array.from(pointers).find(
        ([id]) => id !== e.pointerId,
      )?.[1];
      if (second) {
        const dist = ([x, y]: XY) => Math.hypot(x - second[0], y - second[1]);
        if (dist(prev) > 1) zoom(dist(next) / dist(prev), second);
      } else {
        cam.x += next[0] - prev[0];
        cam.y += next[1] - prev[1];
        if (tap && Math.hypot(tap[0] - next[0], tap[1] - next[1]) > 5)
          tap = undefined;
        request();
      }
      pointers.set(e.pointerId, next);
    };
    const up = (e: PointerEvent) => {
      if (pointers.delete(e.pointerId) && tap && e.type === "pointerup")
        pick(point(e));
      tap = undefined;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(
        Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.003),
        point(e),
      );
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Home") fit();
      else if (e.key === "+" || e.key === "=") zoom(1.5);
      else if (e.key === "-") zoom(1 / 1.5);
      else if (e.key === "ArrowLeft") cam.x += 60;
      else if (e.key === "ArrowRight") cam.x -= 60;
      else if (e.key === "ArrowDown") cam.y -= 60;
      else if (e.key === "ArrowUp") cam.y += 60;
      else return;
      e.preventDefault();
      request();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("keydown", key);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      actions.current = null;
      refresh.current = () => {};
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("keydown", key);
    };
  }, [grid, actions]);
  return (
    <canvas
      className="basic-canvas"
      ref={canvas}
      tabIndex={0}
      aria-label="Basic grid map. Drag or use arrow keys to pan, plus and minus to zoom, Home to fit. Select an asset for details."
    />
  );
}
