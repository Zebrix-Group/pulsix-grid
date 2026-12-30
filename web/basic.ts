import type { Map as MapView } from "maplibre-gl";
import type { Feature, Position } from "geojson";

export type XY = [number, number];
export type Box = [XY, XY];
export type Camera = { x: number; y: number; scale: number };
export type Frame = {
  left: number;
  top: number;
  width: number;
  height: number;
};

// Mercator in degrees, with the seam east of Alaska rather than at the Aleutians.
export function project([lon, lat]: Position): XY {
  const radians = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [
    lon > 120 ? lon - 360 : lon,
    (-Math.asinh(Math.tan(radians)) * 180) / Math.PI,
  ];
}
export function frame(w: number, h: number, national: boolean): Frame {
  const side = !national && w > 1050;
  const top = national ? 16 : w > 1050 ? 18 : 60;
  return {
    left: side ? 230 : 12,
    top,
    width: Math.max(1, w - (side ? 520 : 24)),
    height: Math.max(1, h - top - 78),
  };
}
export function fitBasic(bounds: number[][], f: Frame): Camera {
  const [x0, y0] = project(bounds[0]),
    [x1, y1] = project(bounds[1]);
  const scale = Math.min(
    f.width / Math.abs(x1 - x0),
    f.height / Math.abs(y1 - y0),
  );
  return {
    scale,
    x: f.left + f.width / 2 - (scale * (x0 + x1)) / 2,
    y: f.top + f.height / 2 - (scale * (y0 + y1)) / 2,
  };
}
export function zoomBasic(
  cam: Camera,
  at: XY,
  factor: number,
  base: number,
): Camera {
  const scale = Math.min(base * 512, Math.max(base * 0.65, cam.scale * factor));
  return {
    scale,
    x: at[0] + ((cam.x - at[0]) * scale) / cam.scale,
    y: at[1] + ((cam.y - at[1]) * scale) / cam.scale,
  };
}
export function paths({ geometry: g }: Feature): Position[][] {
  switch (g.type) {
    case "LineString":
      return [g.coordinates];
    case "Polygon":
    case "MultiLineString":
      return g.coordinates;
    case "MultiPolygon":
      return g.coordinates.flat();
    default:
      return [];
  }
}
export function voltageColor(kv: number) {
  return kv >= 345
    ? "#22ff88"
    : kv >= 200
      ? "#48e2cc"
      : kv >= 115
        ? "#5ec0f7"
        : kv >= 69
          ? "#4687ac"
          : "#6c8a81";
}
export function segmentDistance([x, y]: XY, [x0, y0]: XY, [x1, y1]: XY) {
  const dx = x1 - x0,
    dy = y1 - y0;
  const t = Math.min(
    1,
    Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
}

export type Reason = "startup" | "lost" | "manual";
// Keep the browser's WebGL context out of the fallback. Retry does not reload
// the document or discard local imports. Data fetch errors stay separate.
export function startMap(
  root: HTMLElement,
  start: () => MapView,
  fail: (why: Reason) => void,
) {
  let m: MapView;
  try {
    m = start();
  } catch (error) {
    console.warn(
      "Pulsix Grid switched to the basic renderer",
      error instanceof Error ? error.name : "initialization",
    );
    root.replaceChildren();
    fail("startup");
    return;
  }
  const canvas = m.getCanvas();
  const lost = () => fail("lost");
  canvas.addEventListener("webglcontextlost", lost);
  return () => {
    canvas.removeEventListener("webglcontextlost", lost);
    m.remove();
  };
}

export function resizeBasic(
  cam: Camera,
  before: XY,
  after: XY,
  ratio: number,
): Camera {
  return {
    x: after[0] + (cam.x - before[0]) * ratio,
    y: after[1] + (cam.y - before[1]) * ratio,
    scale: cam.scale * ratio,
  };
}
