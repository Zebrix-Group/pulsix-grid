import { useMemo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LngLat, LngLatBounds, type Map as MapView } from "maplibre-gl";
import { Scan } from "lucide-react";
import type { Grid, Twin } from "./model.ts";
import type { Directory, Profile } from "./utilityData.ts";
import type { Node, Edge } from "./relations.ts";
import { graphArcs, type XY } from "./graphArcs.ts";

const labels = { report: "Reported", nearby: "Nearby", overlap: "Overlap" };
export function MapLinks({
  map,
  node,
  grid,
  twins,
  directory,
  shape,
  reported,
  nearby,
  overlaps,
  go,
}: {
  map: MapView;
  node: Node;
  grid: Grid;
  twins: Twin[];
  directory: Directory;
  shape?: Profile["territory"];
  reported: Edge[];
  nearby: Edge[];
  overlaps: Edge[];
  go: (n: Node) => void;
}) {
  const [visible, show] = useState(true);
  const svg = useRef<SVGSVGElement>(null);
  const all = useMemo(
    () =>
      graphArcs(
        node,
        grid.layers,
        twins,
        directory,
        shape,
        reported,
        nearby,
        overlaps,
      ),
    [
      node.layer,
      node.ref,
      grid,
      twins,
      directory,
      shape,
      reported,
      nearby,
      overlaps,
    ],
  );
  const arcs = useMemo(() => all.slice(0, 64), [all]);
  useEffect(() => {
    const el = svg.current;
    if (!el || !visible || !arcs.length) return;
    // Project each anchor on the current terrain or globe. Do not draw through the planet.
    function project(at: XY) {
      const coord = LngLat.convert(at);
      if (map.transform.isLocationOccluded(coord)) return;
      const p = map.project(coord);
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
    }
    const nodes = Array.from(el.querySelectorAll("g")).map((group) => ({
      group,
      path: group.querySelector("path")!,
      source: group.querySelector("circle")!,
      end: group.querySelector("circle:last-child")!,
    }));
    function redraw() {
      arcs.forEach(({ start, end }, i) => {
        const a = project(start),
          b = project(end);
        const n = nodes[i];
        n.group.style.display = a && b ? "" : "none";
        if (!a || !b) return;
        const lift = Math.min(118, Math.hypot(a.x - b.x, a.y - b.y) * 0.42);
        n.path.setAttribute(
          "d",
          [
            "M",
            a.x,
            a.y,
            "Q",
            (a.x + b.x) / 2,
            (a.y + b.y) / 2 - lift,
            b.x,
            b.y,
          ].join(" "),
        );
        n.source.setAttribute("cx", String(a.x));
        n.source.setAttribute("cy", String(a.y));
        n.end.setAttribute("cx", String(b.x));
        n.end.setAttribute("cy", String(b.y));
      });
    }
    map.on("render", redraw);
    redraw();
    return () => {
      map.off("render", redraw);
    };
  }, [map, arcs, visible]);
  if (!arcs.length) return null;
  function fit() {
    show(true);
    const bounds = new LngLatBounds();
    for (const a of arcs) {
      bounds.extend(a.start);
      bounds.extend(a.end);
    }
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const side = w > 1050 ? Math.min(330, w * 0.28) : w * 0.1;
    const camera = map.cameraForBounds(bounds, {
      padding: { top: h * 0.21, bottom: h * 0.26, left: side, right: side },
      maxZoom: 14,
    });
    if (camera)
      map.easeTo({
        center: camera.center,
        zoom: camera.zoom,
        pitch: 45,
        bearing: 0,
        duration: 700,
      });
  }
  return (
    <div className="arc-key">
      <div>
        <button
          type="button"
          aria-pressed={visible}
          onClick={() => show(!visible)}
        >
          3D links · {arcs.length}
          {all.length > arcs.length ? " of " + all.length : ""}
        </button>
        <button type="button" onClick={fit}>
          <Scan size={13} />
          Fit links
        </button>
      </div>
      {visible && (
        <>
          <div>
            {Array.from(new Set(arcs.map((a) => a.kind))).map((kind) => (
              <span key={kind} className={"arc-" + kind}>
                {labels[kind]}
              </span>
            ))}
          </div>
          <small>
            Arcs show relationships, not power flow. Utility points represent
            areas.
          </small>
          {createPortal(
            <svg className="relationship-arcs" ref={svg} aria-hidden="true">
              {arcs.map(({ target, kind }) => (
                <g
                  key={target.layer + ":" + target.ref}
                  className={"arc-" + kind}
                >
                  <title>
                    {labels[kind]} · {target.name} · {target.detail}
                  </title>
                  <path fill="none" />
                  <circle r="4" />
                  <circle
                    r="5.5"
                    onClick={(event) => {
                      event.stopPropagation();
                      go(target);
                    }}
                  />
                </g>
              ))}
            </svg>,
            map.getContainer(),
          )}
        </>
      )}
    </div>
  );
}
