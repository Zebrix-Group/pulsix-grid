import { useEffect, useMemo, useState } from "react";
import {
  Network,
  Factory,
  ChevronDown,
  ChevronRight,
  Cable,
  Building2,
  Landmark,
  Zap,
} from "lucide-react";
import type { Grid, Twin } from "./model.ts";
import { region } from "./region.ts";
import { checkAreas, type Directory } from "./utilityData.ts";
import {
  contains,
  fromDirectory,
  links,
  type Catalog,
  type Node,
  type Edge,
} from "./relations.ts";
import { MapLinks } from "./MapLinks.tsx";
import type { Map as MapView } from "maplibre-gl";
import type { Profile } from "./utilityData.ts";
import "./relationships.css";

const base = import.meta.env.BASE_URL;
const labels = {
  utility: "Utility",
  plants: "Plant",
  stations: "Substation",
  lines: "Line",
  twins: "Building",
};
const icons = {
  utility: Landmark,
  plants: Factory,
  stations: Zap,
  lines: Cable,
  twins: Building2,
};
type Props = {
  map?: MapView;
  shape?: Profile["territory"];
  node: Node;
  grid: Grid;
  twins?: Twin[];
  go: (n: Node) => void;
};
const params = new URLSearchParams(location.search);
export const openGraph =
  !!params.get("utilities") && params.get("relationships") === "1";
type Panel = "detail" | "utility";
export function useRelationshipPanels(
  follow: Props["go"],
  map: MapView | undefined,
  raised: boolean,
) {
  const [active, set] = useState<Panel | undefined>(
    openGraph ? "utility" : undefined,
  );
  return (side: Panel) => ({
    open: active === side,
    map: raised ? map : undefined,
    toggle: (value: boolean) => set(value ? side : undefined),
    go: (target: Node) => {
      set(target.layer === "utility" ? "utility" : "detail");
      follow(target);
    },
  });
}
const none: Twin[] = [];
async function get(path: string) {
  const r = await fetch(base + path, {
    signal: AbortSignal.timeout(20000),
    headers: { "X-Grid-View": "relationships-v1" },
  });
  if (!r.ok) throw Error();
  return r.json();
}
type Source = Catalog & { directory: Directory };
let cache: Promise<Source> | undefined;
let directory: Promise<Directory> | undefined;
function readDirectory(): Promise<Directory> {
  return (directory ??= get("data/utilities.json")
    .then((d: Directory) => {
      if (d.year !== 2025) throw Error();
      return d;
    })
    .catch((e) => {
      directory = undefined;
      throw e;
    }));
}
async function load() {
  if (base === "/" && (await get("api/config")).relationships) {
    const data = await get("api/relationships");
    if (data.version !== 1 || !/^US-[0-9a-f]{64}$/.test(data.release))
      throw Error();
    return { ...(data as Catalog), directory: await readDirectory() };
  }
  const d = await readDirectory();
  return { ...fromDirectory(d), directory: d };
}
async function coverage() {
  const [d, doc]: [Directory, Parameters<typeof checkAreas>[2]] =
    await Promise.all([readDirectory(), get("data/utility-areas-tx.json")]);
  return { data: d, areas: checkAreas(d, "tx", doc) };
}
let outlines: ReturnType<typeof coverage> | undefined;
function Branch({
  title,
  edges,
  go,
}: {
  title: string;
  edges: Edge[];
  go: Props["go"];
}) {
  const [limit, more] = useState(5);
  if (!edges.length) return null;
  return (
    <div className="branch">
      <h4>
        {title}
        <b>{edges.length}</b>
      </h4>
      {edges.slice(0, limit).map((e) => {
        const Icon = icons[e.layer];
        return (
          <button
            type="button"
            key={e.layer + ":" + e.ref}
            onClick={() => go(e)}
          >
            <Icon size={15} />
            <span>
              <strong>{e.name}</strong>
              <small>
                {labels[e.layer]} · {e.detail}
                {e.layer === "lines" ? " · " + e.ref : ""}
              </small>
            </span>
            <ChevronRight size={14} />
          </button>
        );
      })}
      {edges.length > limit && (
        <button
          type="button"
          className="more-links"
          onClick={() => more(limit + 10)}
        >
          Show more ({edges.length - limit})
        </button>
      )}
    </div>
  );
}
function Tree({ node, grid, twins = none, go, map, shape }: Props) {
  const [data, set] = useState<Source>(),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  const [areas, save] = useState<Awaited<ReturnType<typeof coverage>>>(),
    [areaFailed, noArea] = useState(false);
  const useAreas =
    twins.length > 0 &&
    region === "texas" &&
    (node.layer === "twins" || node.layer === "utility");
  useEffect(() => {
    let live = true;
    fail(false);
    noArea(false);
    (cache ??= load())
      .then((x) => {
        if (live) set(x);
      })
      .catch(() => {
        cache = undefined;
        if (live) fail(true);
      });
    if (useAreas)
      (outlines ??= coverage())
        .then((x) => {
          if (live) save(x);
        })
        .catch(() => {
          outlines = undefined;
          if (live) noArea(true);
        });
    return () => {
      live = false;
    };
  }, [useAreas, attempt]);
  const result = useMemo(
    () =>
      data &&
      links(
        node,
        region === "national" ? { plants: grid.layers.plants } : grid.layers,
        data,
        twins,
      ),
    [data, node.layer, node.ref, grid, twins],
  );
  const candidates = useMemo(() => {
    const edges: Edge[] = [];
    if (!data || !areas || !useAreas) return edges;
    // No location or private identifier leaves the tab. Preserve every overlap.
    for (const t of twins) {
      if (node.layer === "twins" && t.key !== node.ref) continue;
      for (const [key, shape] of Object.entries(areas.areas)) {
        if (node.layer === "utility" && key !== node.ref) continue;
        const p = areas.data.profiles[key];
        if (!data.profiles[key] || !contains(shape, t.origin)) continue;
        const detail = p.archiveName
          ? "Historical estimate"
          : "Published outline";
        edges.push(
          node.layer === "utility"
            ? { layer: "twins", name: t.name, ref: t.key, detail }
            : { layer: "utility", name: p.name, ref: key, detail },
        );
      }
    }
    return edges.sort(
      (a, b) =>
        Number(a.detail === "Historical estimate") -
        Number(b.detail === "Historical estimate"),
    );
  }, [data, areas, twins, node.layer, node.ref, useAreas]);
  if (failed)
    return (
      <button onClick={() => retry(attempt + 1)}>
        Relationships unavailable · Retry
      </button>
    );
  if (!result || !data)
    return <small role="status">Finding relationships…</small>;
  const counts = node.layer === "utility" && data.profiles[node.ref];
  return (
    <>
      <div className="graph-root">
        <Network size={16} />
        <span>
          <strong>{node.name}</strong>
          <small>
            {data.release
              ? "Neo4j snapshot · " + data.release.slice(3, 11)
              : "Map reports · EIA 2025"}
          </small>
        </span>
      </div>
      {map && (
        <MapLinks
          map={map}
          node={node}
          grid={grid}
          twins={twins}
          directory={data.directory}
          shape={shape}
          reported={result.reported}
          nearby={result.nearby}
          overlaps={candidates}
          go={go}
        />
      )}
      {counts && data.release && (
        <div className="graph-note">
          {counts[1]} utility schedules · {counts[2]} program records
        </div>
      )}
      <Branch
        title="Infrastructure filings"
        edges={result.reported.filter(
          (e) =>
            e.layer === "lines" ||
            e.layer === "stations" ||
            node.layer === "lines" ||
            node.layer === "stations",
        )}
        go={go}
      />
      <Branch
        title="Plant system reports"
        edges={result.reported.filter(
          (e) => e.layer === "plants" || node.layer === "plants",
        )}
        go={go}
      />
      {!result.reported.length && node.layer !== "twins" && (
        <div className="graph-note">
          No matching connection report or filing in this view.
        </div>
      )}
      {result.reported.length > 0 && (
        <div className="graph-note">
          {node.layer === "plants"
            ? "The connected system can have a different owner than the plant."
            : node.layer === "utility"
              ? "Plant reports identify the connected system. Filings may describe joint or former owners."
              : "The filing may describe joint or former ownership."}
        </div>
      )}
      <Branch title="Territory overlap" edges={candidates} go={go} />
      {useAreas && (
        <div className="graph-note">
          {areaFailed
            ? "Outlines unavailable."
            : !areas
              ? "Checking Texas outlines…"
              : !candidates.length
                ? "No matching Texas outline."
                : "Overlap alone cannot confirm electric service."}
        </div>
      )}
      <Branch title="Nearby on the map" edges={result.nearby} go={go} />
      {region !== "national" && node.layer !== "utility" && (
        <div className="graph-note">
          {result.nearby.length
            ? "Closest two per type within 25 km. Distance does not establish a grid connection."
            : "No other mapped assets within 25 km."}
        </div>
      )}
    </>
  );
}
export function Relationships({
  open,
  toggle,
  ...props
}: Props & { open: boolean; toggle: (value: boolean) => void }) {
  return (
    <section className="graph-links">
      <button
        type="button"
        className="graph-open"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <Network size={16} />
        Relationships
        <ChevronDown size={15} />
      </button>
      {open && (
        <Tree key={props.node.layer + ":" + props.node.ref} {...props} />
      )}
    </section>
  );
}
