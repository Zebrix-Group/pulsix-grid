import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { LngLatBounds, LngLat, type Map as MapView } from "maplibre-gl";
import type { Position } from "geojson";
import { coordinates, type Stop, type Site, type Route } from "./trace.ts";

export function TraceMap({
  map,
  site,
  station,
  route,
  raised,
}: {
  map: MapView;
  site: Site;
  station?: Stop;
  route?: Route;
  raised: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const sub = station && coordinates(station.asset);
  const plant = route?.plant && coordinates(route.plant.asset);
  const path = route?.coords;
  useEffect(() => {
    const el = ref.current!;
    const points = [site.xy, sub, plant];
    const all = [...points, ...(path ?? [])].filter((x): x is Position => !!x);
    const bounds = new LngLatBounds();
    for (const p of all) bounds.extend([p[0], p[1]]);
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const small = w < 760;
    const padX = Math.min(355, w * 0.32);
    const camera = map.cameraForBounds(bounds, {
      padding: {
        top: Math.round(h * 0.15),
        bottom: Math.round(h * (small ? 0.55 : 0.23)),
        left: small ? 30 : padX,
        right: small ? 30 : padX,
      },
      maxZoom: 14,
    });
    if (camera)
      map.easeTo({
        center: camera.center,
        zoom: camera.zoom,
        pitch: raised ? 42 : 0,
        bearing: 0,
        duration: 600,
      });
    const markers = el.querySelectorAll("g");
    const lines = el.querySelectorAll("path");
    function draw() {
      function project(p: Position) {
        const xy = new LngLat(p[0], p[1]);
        if (map.transform.isLocationOccluded(xy)) return null;
        const { x, y } = map.project(xy);
        return Number.isFinite(x + y)
          ? x.toFixed(1) + " " + y.toFixed(1)
          : null;
      }
      points.forEach((p, i) => {
        const xy = p && project(p);
        markers[i].style.display = xy ? "" : "none";
        if (xy) markers[i].setAttribute("transform", "translate(" + xy + ")");
      });
      const segment = (a?: Position, b?: Position) => {
        if (!a || !b) return "";
        const x = project(a),
          y = project(b);
        return x && y ? "M" + x + "L" + y : "";
      };
      lines[0].setAttribute(
        "d",
        segment(site.xy, sub) +
          segment(sub, path?.[0]) +
          segment(path?.at(-1), plant),
      );
      let pen = false;
      const d =
        path
          ?.map((p) => {
            const xy = project(p);
            if (!xy) {
              pen = false;
              return "";
            }
            const op = pen ? "L" : "M";
            pen = true;
            return op + xy;
          })
          .join("") ?? "";
      lines[1].setAttribute("d", d);
      lines[2].setAttribute("d", d);
    }
    draw();
    map.on("render", draw);
    return () => {
      map.off("render", draw);
    };
  }, [map, site, sub, path, plant, raised]);
  return createPortal(
    <svg ref={ref} className="trace-overlay" aria-hidden="true">
      <path stroke="#ffc665" strokeWidth={3} strokeDasharray="4 6" />
      <path stroke="#052324" strokeWidth={7} />
      <path stroke="#33ffd0" strokeWidth={3.5} />
      {["#fafafa", "#ffc665", "#7fcdff"].map((color, i) => (
        <g key={color}>
          <circle r={11} fill="#02231f" stroke={color} strokeWidth={2} />
          <text fill={color} y={4} textAnchor="middle">
            {i + 1}
          </text>
        </g>
      ))}
    </svg>,
    map.getContainer(),
  );
}
