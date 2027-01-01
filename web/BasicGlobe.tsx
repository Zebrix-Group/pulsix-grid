import { useEffect, useRef } from "react";
import type { Position } from "geojson";
import type { Options } from "./BasicMap.tsx";
import { paths, type XY } from "./basic.ts";
import { gestures } from "./gestures.ts";
import { display, type Grid } from "./model.ts";
import { beyond, plantColumns, taller } from "./globe/columns.ts";
import { ids, markets } from "./region.ts";
import { pickColumn } from "./scene/plants.ts";
import {
  loadManifest,
  loadTiles,
  type GlobeManifest,
  type Tiles,
} from "./scene/pack.ts";
import {
  home,
  inSight,
  onSphere,
  paint,
  pan3,
  path3,
  toScreen,
  view3,
  zoom3,
  type Camera3,
  type Path3,
  type Photo,
  type Vec,
} from "./sphere.ts";

const assets = import.meta.env.BASE_URL + "assets/";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Smallest step between points of a line, in sphere radii: far, near, full. */
const gaps = [0.002, 0.0005, 0];

/** Join the packed tiles of one zoom level into a single picture. */
async function photo(
  tiles: Tiles,
  z: number,
  keep: (x: number, y: number) => boolean = () => true,
): Promise<Photo | undefined> {
  const found = [...tiles].flatMap(([key, body]) => {
    const [tz, x, y] = key.split("/").map(Number);
    return tz === z && keep(x, y) ? [{ x, y, body }] : [];
  });
  if (!found.length) return;
  const x = Math.min(...found.map((t) => t.x)),
    y = Math.min(...found.map((t) => t.y));
  const canvas = document.createElement("canvas");
  canvas.width = 256 * (Math.max(...found.map((t) => t.x)) - x + 1);
  canvas.height = 256 * (Math.max(...found.map((t) => t.y)) - y + 1);
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  await Promise.all(
    found.map(async (t) => {
      const image = await createImageBitmap(new Blob([t.body as BlobPart]));
      c.drawImage(image, 256 * (t.x - x), 256 * (t.y - y), 256, 256);
      image.close();
    }),
  );
  const { width: w, height: h } = canvas;
  const { data } = c.getImageData(0, 0, w, h);
  return { z, x, y, w, h, pixels: new Uint32Array(data.buffer) };
}

function prepare(grid: Grid) {
  const levels = (key: string) => {
    const lines: Position[][] = (grid.layers[key] ?? []).flatMap(paths);
    return gaps.map((gap) => lines.map((l) => path3(l, gap)));
  };
  return { borders: levels("borders"), lines: levels("lines") };
}

const shades = new Map<string, [string, string, string]>();
/** The lit side, the far side and the lid of a column. */
function faces(color: string) {
  let made = shades.get(color);
  if (!made) {
    const n = parseInt(color.slice(1), 16);
    const tint = (by: number) =>
      `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.min(255, Math.round(v * by))).join()})`;
    shades.set(color, (made = [tint(0.95), tint(0.58), tint(1.2)]));
  }
  return made;
}

/** The national globe for browsers whose graphics acceleration is off. */
export function BasicGlobe(options: Options) {
  const canvas = useRef<HTMLCanvasElement>(null),
    label = useRef<HTMLDivElement>(null);
  const latest = useRef(options);
  const refresh = useRef<() => void>(() => {});
  const { grid, actions } = options;
  useEffect(() => {
    latest.current = options;
  });
  useEffect(
    () => refresh.current(),
    [options.layers.lines, options.selected, options.regions, options.colors],
  );
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const data = prepare(grid);
    const facts = new Map(
      grid.layers.plants.map((f) => [String(f.properties!.ref), f.properties!]),
    );
    const ground = document.createElement("canvas"),
      earth = ground.getContext("2d")!;
    const names = Object.fromEntries(
      ids.map((id) => [id, onSphere(markets[id].center)]),
    );
    let photos: Photo[] = [];
    const size = { w: 0, h: 0 };
    let dpr = 1,
      raf = 0,
      flight = 0,
      rest = 0,
      stopped = false;
    let cam: Camera3 = calm()
      ? { ...home, zoom: 1 }
      : { lng: -150, lat: 20, zoom: 0.32 };
    type Shown = { ref: string; base: XY; top: XY };
    let shown: Shown[] = [];
    let columns: (ReturnType<typeof plantColumns>[number] & { at: Vec })[] = [],
      made: unknown[] = [];
    function stand() {
      const { regions = [], colors = {} } = latest.current;
      if (made[0] === regions && made[1] === colors) return;
      made = [regions, colors];
      columns = plantColumns(
        grid.layers.plants,
        (r) => colors[r] ?? "#aab9c5",
        { visible: regions },
      )
        // The north is farther away, so it is drawn first.
        .sort((a, b) => b.lat - a.lat)
        .map((c) => ({
          ...c,
          at: onSphere([c.lng, c.lat]),
          // One scale for every state, as there is no note here to explain two.
          pixels: beyond(c.lng) ? Math.max(0.6, c.pixels / taller) : c.pixels,
        }));
    }

    /** Draw coarsely now, and sharply once nothing has moved for a moment. */
    function request() {
      if (!raf) raf = requestAnimationFrame(() => draw(true));
      clearTimeout(rest);
      rest = window.setTimeout(() => {
        cancelAnimationFrame(raf);
        draw(false);
      }, 160);
    }
    refresh.current = request;
    function fly(to: Camera3, time = 1400) {
      cancelAnimationFrame(flight);
      if (calm()) {
        cam = to;
        return request();
      }
      const from = cam,
        start = performance.now();
      const turn = ((((to.lng - from.lng + 180) % 360) + 360) % 360) - 180;
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - start) / time)),
          k = t * t * (3 - 2 * t);
        cam = {
          lng: from.lng + turn * k,
          lat: from.lat + (to.lat - from.lat) * k,
          zoom: from.zoom * (to.zoom / from.zoom) ** k,
        };
        request();
        if (t < 1) flight = requestAnimationFrame(step);
      };
      flight = requestAnimationFrame(step);
    }
    const hold = (next: Camera3) => {
      cancelAnimationFrame(flight);
      cam = next;
      request();
    };
    const fit = (time?: number) => fly({ ...home, zoom: 1 }, time);
    const zoom = (by: number, at?: XY) => hold(zoom3(cam, size, by, at));
    actions.current = {
      zoom,
      fit: () => fit(),
      focus: ([lng, lat]) => fly({ lng, lat, zoom: Math.max(cam.zoom, 5) }),
    };

    function draw(moving: boolean) {
      raf = 0;
      const { w, h } = size;
      if (!w || !h || stopped) return;
      stand();
      const c = ctx!,
        v = view3(cam, size);
      const { layers, selected } = latest.current;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const sky = c.createRadialGradient(w / 2, 0, 0, w / 2, 0, Math.max(w, h));
      sky.addColorStop(0, "#071326");
      sky.addColorStop(0.7, "#02050b");
      c.fillStyle = sky;
      c.fillRect(0, 0, w, h);
      // Stars stay put. A fixed sequence keeps them from flickering.
      c.fillStyle = "#c8d8ff";
      for (let i = 1, s = 7; i < 220; i++) {
        s = (s * 16807) % 2147483647;
        const x = (s % 9973) / 9973;
        s = (s * 16807) % 2147483647;
        c.globalAlpha = 0.15 + ((s >> 8) % 100) / 180;
        const one = i % 9 ? 1 : 1.7;
        c.fillRect(x * w, ((s % 9967) / 9967) * h, one, one);
      }
      c.globalAlpha = 1;
      const rim = Math.max(14, v.r * 0.035);
      const air = c.createRadialGradient(
        v.x,
        v.y,
        v.r - 2,
        v.x,
        v.y,
        v.r + rim,
      );
      air.addColorStop(0, "rgba(112,176,255,.55)");
      air.addColorStop(0.3, "rgba(80,140,240,.2)");
      air.addColorStop(1, "rgba(60,110,220,0)");
      c.fillStyle = air;
      c.beginPath();
      c.arc(v.x, v.y, v.r + rim, 0, 7);
      c.fill();

      const step = moving ? 3 : 1;
      const cols = Math.ceil(w / step),
        rows = Math.ceil(h / step);
      ground.width = cols;
      ground.height = rows;
      const image = earth.createImageData(cols, rows);
      paint(
        new Uint32Array(image.data.buffer),
        cols,
        rows,
        step,
        v,
        // Fine photos shimmer from far away.
        photos.filter((p) => p.z < 6 || cam.zoom > 1.4),
        !moving,
      );
      earth.putImageData(image, 0, 0);
      c.drawImage(ground, 0, 0, cols * step, rows * step);

      const level = moving || cam.zoom < 1.6 ? 0 : cam.zoom < 6 ? 1 : 2;
      const stroke = (sets: Path3[][], color: string, width: number) => {
        c.beginPath();
        for (const p of sets[level]) {
          if (!inSight(v, p, size)) continue;
          let pen = false;
          for (let i = 0; i < p.at.length; i += 3) {
            const [x, y, depth] = toScreen(v, [
              p.at[i],
              p.at[i + 1],
              p.at[i + 2],
            ]);
            if (depth <= 0) pen = false;
            else if (pen) c.lineTo(x, y);
            else {
              c.moveTo(x, y);
              pen = true;
            }
          }
        }
        c.strokeStyle = color;
        c.lineWidth = width;
        c.stroke();
      };
      c.lineJoin = "round";
      stroke(data.borders, "rgba(190,215,205,.5)", 0.8);
      if (layers.lines) stroke(data.lines, "rgba(118,220,185,.5)", 0.7);

      shown = [];
      const stretch = Math.min(2.2, cam.zoom ** 0.35),
        wider = Math.min(3, cam.zoom ** 0.45);
      let chosen: (() => void) | undefined;
      for (const col of columns) {
        const base = toScreen(v, col.at);
        if (base[2] <= 0.02) continue;
        const [x0, y0] = base;
        if (x0 < -20 || x0 > w + 20 || y0 < -20 || y0 > h + 170) continue;
        const [x1, y1] = toScreen(v, col.at, col.pixels * stretch);
        const half = col.width * wider;
        const [lit, dark, lid] = faces(col.color);
        if (!moving)
          shown.push({ ref: col.ref, base: [x0, y0], top: [x1, y1] });
        if (y0 - y1 < 2 && col.ref !== selected) {
          // Too short to have sides at this size.
          c.fillStyle = lit;
          c.fillRect(x0 - half, y1 - half / 2, half * 2, y0 - y1 + half);
          continue;
        }
        const side = (from: number, to: number, fill: string) => {
          c.fillStyle = fill;
          c.beginPath();
          c.moveTo(x0 + from, y0);
          c.lineTo(x1 + from, y1);
          c.lineTo(x1 + to, y1);
          c.lineTo(x0 + to, y0);
          c.fill();
        };
        const solid = () => {
          side(-half, half * 0.15, lit);
          side(half * 0.15, half, dark);
          c.fillStyle = lid;
          c.beginPath();
          c.ellipse(x1, y1, half, half * 0.6, 0, 0, 7);
          c.fill();
        };
        solid();
        if (col.ref === selected)
          chosen = () => {
            solid();
            c.strokeStyle = "#fff";
            c.lineWidth = 2;
            c.beginPath();
            c.ellipse(x0, y0, half + 5, (half + 5) * 0.6, 0, 0, 7);
            c.stroke();
          };
      }
      chosen?.();
      c.font = "bold 11px system-ui";
      c.textAlign = "center";
      c.textBaseline = "middle";
      const { regions = [], colors = {} } = latest.current;
      for (const id of ids) {
        if (!regions.includes(id) || w < 760) continue;
        const [x, y, depth] = toScreen(v, names[id]);
        if (depth <= 0.1) continue;
        const text = markets[id].label,
          half = c.measureText(text).width / 2 + 8;
        c.beginPath();
        c.roundRect(x - half, y - 12, half * 2, 24, 5);
        c.fillStyle = "rgba(5,10,12,.86)";
        c.fill();
        c.strokeStyle = colors[id] ?? "#fff";
        c.lineWidth = 1;
        c.stroke();
        c.fillStyle = "#eff7f3";
        c.fillText(text, x, y);
      }
      el.setAttribute(
        "aria-description",
        "Zoom " + Math.round(100 * cam.zoom) + "% of the national view",
      );
    }

    const resize = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      size.w = el.clientWidth;
      size.h = el.clientHeight;
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      el.width = Math.round(size.w * dpr);
      el.height = Math.round(size.h * dpr);
      request();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    if (cam.zoom !== 1) fit(2600);

    void (async () => {
      const files = await loadManifest<GlobeManifest>(assets, "national");
      if (!files || stopped) return;
      // Without photos the globe stays dark, with every border and plant.
      try {
        for (const [from, zooms] of [
          [files.world, [3, 4]],
          [files.ground, [5, 6]],
        ] as const) {
          const tiles = await loadTiles(assets, from);
          for (const z of zooms) {
            if (stopped) return;
            // North America alone at 4, to spare memory.
            const p = await photo(
              tiles,
              z,
              z === 4 ? (x, y) => x < 8 && y > 1 && y < 9 : undefined,
            );
            if (p) photos = [...photos, p];
            request();
          }
        }
      } catch {
        /* Keep whatever has loaded. */
      }
    })();

    const reach = (at: XY) => pickColumn(shown, at, 9)?.ref;
    const release = gestures(el, {
      pan: (dx, dy) => hold(pan3(cam, size, dx, dy)),
      zoom,
      fit: () => fit(),
      pick: (at) => {
        const ref = reach(at);
        latest.current.select(ref ? "plants" : "", ref ? facts.get(ref)! : {});
      },
      hover: (at) => {
        const box = label.current;
        if (!box) return;
        const ref = at && reach(at);
        box.hidden = !ref;
        el.style.cursor = ref ? "pointer" : "";
        if (!ref) return;
        const p = facts.get(ref)!;
        box.textContent = `${p.name} · ${display(p.mw)} MW`;
        box.style.transform = `translate(${at[0] + 14}px, ${at[1] - 30}px)`;
      },
    });
    return () => {
      stopped = true;
      observer.disconnect();
      clearTimeout(rest);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(flight);
      actions.current = null;
      refresh.current = () => {};
      release();
    };
  }, [grid, actions]);
  return (
    <>
      <canvas
        className="basic-canvas"
        ref={canvas}
        tabIndex={0}
        aria-label="Globe of the national grid. Each column is a power plant, and taller columns are larger plants. Drag or use arrow keys to turn, plus and minus to zoom, Home to fit. Select a column for details."
      />
      <div ref={label} className="scene-label" hidden />
    </>
  );
}
