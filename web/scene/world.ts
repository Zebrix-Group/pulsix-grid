import maplibregl, {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapView,
} from "maplibre-gl";
import type { Feature } from "geojson";
import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Camera,
  Color,
  DirectionalLight,
  DoubleSide,
  EqualStencilFunc,
  Euler,
  Group,
  IncrementStencilOp,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  Quaternion,
  Scene,
  Vector3,
  Vector4,
  WebGLRenderer,
} from "three";
import { priceAt, zones, type Feeds, type Grid } from "../model.ts";
import { anchors, type Layers } from "../map.ts";
import {
  arrange,
  bays,
  blocks,
  parts,
  shaft,
  tower,
  turbine,
  yard,
  type Part,
  type Placed,
} from "./models.ts";
import { imagery, type Structures, type Tiles } from "./pack.ts";
import {
  beam,
  columnPixels,
  kind,
  kinds,
  pickColumn,
  share,
} from "./plants.ts";
import * as structures from "./structures.ts";
import type { Point3 } from "./structures.ts";
import { daylight, direction, sun, type Sun } from "./sun.ts";
import { mercator, protocol, relief, type Elevation } from "./terrain.ts";

export type State = {
  at: number;
  feeds: Feeds;
  view: Layers;
  kv: number;
  tech: string;
  ref?: string;
};
const id = "world";
const nearZoom = 12.6;
/** Metres within which towers keep their bracing and shadows. */
const detailed = 2400;
const circumference = 40075016.686;
/** Layer types MapLibre drapes over terrain. */
const draped = new Set([
  "background",
  "fill",
  "line",
  "raster",
  "hillshade",
  "color-relief",
]);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lineColor = (kv: number) =>
  kv >= 345
    ? "#22ff88"
    : kv >= 200
      ? "#48e2cc"
      : kv >= 115
        ? "#5ec0f7"
        : kv >= 69
          ? "#4687ac"
          : "#6c8a81";
const mix = (a: string, b: string, t: number) =>
  "#" + new Color(a).lerp(new Color(b), t).getHexString();

type Origin = { x: number; y: number; scale: number };
function originAt(lng: number, lat: number): Origin {
  const [x, y] = mercator(lng, lat);
  return { x, y, scale: 1 / (circumference * Math.cos((lat * Math.PI) / 180)) };
}
type Cast = { mesh: InstancedMesh; shadow: InstancedMesh; base: number[] };
type Instance = { at: Vector3; turn: Quaternion; size: Vector3; base: number };
type Close = Origin & { lng: number; lat: number; radius: number };
const level = new Quaternion();
const spin = (angle: number) =>
  new Quaternion().setFromEuler(new Euler(0, 0, angle));
type Column = {
  ref: string;
  feature: Feature;
  x: number;
  y: number;
  z: number;
  pixels: number;
  color: Color;
  tech: string;
  kind: ReturnType<typeof kind>;
};

/** Everything that stands on the map. Owns its GPU resources until dispose. */
export class World {
  readonly layer: CustomLayerInterface;
  private map: MapView;
  private grid: Grid;
  private elevation: Elevation | null;
  private bounds: [number, number, number, number];
  /** How old an output reading may be, in milliseconds. */
  private oldest: number;
  private still: boolean;
  private renderer?: WebGLRenderer;
  private camera = new Camera();
  private wide = new Scene();
  private close = new Scene();
  private wideOrigin: Origin;
  private closeOrigin?: Close;
  private shadows = new Scene();
  private shade = new MeshBasicMaterial({
    color: "#03080c",
    transparent: true,
    side: DoubleSide,
    depthTest: false,
    depthWrite: false,
    // Darken each pixel once, however many shadows cross it.
    stencilWrite: true,
    stencilFunc: EqualStencilFunc,
    stencilZPass: IncrementStencilOp,
  });
  private casts: Cast[] = [];
  private solids?: { shadow: Mesh; base: Float32Array };
  private beacons?: Points;
  private mapped?: Structures;
  private firstVertex?: Uint32Array;
  private photos = new Set<string>();
  private lineOpacity: unknown;
  private columns: Column[];
  private shafts: InstancedMesh;
  private beams = new Group();
  private lights: { sun: DirectionalLight; fill: AmbientLight }[] = [];
  private wideMatrix = new Matrix4();
  private lines?: Map<number, number[]>;
  private rotors?: { cast: Cast; list: Instance[] };
  private panels?: { cast: Cast; list: Instance[]; bearing: number[] };
  private state?: State;
  private sun: Sun = { azimuth: 180, elevation: 45 };
  private target: Sun = { azimuth: 180, elevation: 45 };
  private lit?: number;
  private born = 0;
  private last = 0;
  private drawnZoom = -1;
  private saved: (() => void)[] = [];
  private dead = false;

  constructor(
    map: MapView,
    grid: Grid,
    elevation: Elevation | null,
    still: boolean,
    bounds: [number, number, number, number],
    oldest = 900000,
  ) {
    this.map = map;
    this.grid = grid;
    this.elevation = elevation;
    this.still = still;
    this.bounds = bounds;
    this.oldest = oldest;
    const [[west, south], [east, north]] = map.getBounds().toArray();
    this.wideOrigin = originAt((west + east) / 2, (south + north) / 2);
    this.columns = grid.layers.plants.flatMap((feature): Column[] => {
      if (feature.geometry.type !== "Point") return [];
      const p = feature.properties!;
      const [lng, lat] = feature.geometry.coordinates;
      const type = kind(p.technology ?? p.tech);
      return [
        {
          ref: p.ref,
          feature,
          ...this.place(this.wideOrigin, lng, lat),
          pixels: columnPixels(p.mw),
          color: new Color(kinds[type].color),
          tech: p.tech ?? "",
          kind: type,
        },
      ];
    });
    this.shafts = new InstancedMesh(
      shaft(6, 0.22, 1),
      new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
      this.columns.length,
    );
    this.shafts.frustumCulled = false;
    this.wide.add(this.shafts, this.beams);
    for (const scene of [this.wide, this.close]) {
      const lights = {
        sun: new DirectionalLight(0xffffff, 2),
        fill: new AmbientLight(0xffffff, 1),
      };
      scene.add(lights.sun, lights.fill);
      this.lights.push(lights);
    }
    this.layer = {
      id,
      type: "custom",
      renderingMode: "3d",
      onAdd: (_map, gl) => {
        this.renderer = new WebGLRenderer({
          canvas: map.getCanvas(),
          context: gl as WebGL2RenderingContext,
          antialias: true,
        });
        this.renderer.autoClear = false;
      },
      render: (_gl, args) => this.render(args),
      onRemove: () => this.renderer?.dispose(),
    };
    this.dress();
    map.addLayer(this.layer);
    map.on("move", this.follow);
    this.born = performance.now();
  }

  private ground(lng: number, lat: number) {
    return (this.elevation?.at(lng, lat) ?? 0) * relief;
  }
  private place(o: Origin, lng: number, lat: number) {
    const [x, y] = mercator(lng, lat);
    return {
      x: (x - o.x) / o.scale,
      y: -(y - o.y) / o.scale,
      z: this.elevation ? this.ground(lng, lat) : 0,
    };
  }

  /** Swap the flat backdrop for terrain and remember how to undo it. */
  private dress() {
    const map = this.map;
    const paint = (layer: string, name: string, value: unknown) => {
      const before = map.getPaintProperty(layer, name as never);
      map.setPaintProperty(layer, name as never, value as never);
      this.saved.push(() =>
        map.setPaintProperty(layer, name as never, before as never),
      );
    };
    const ceiling = map.getMaxPitch();
    map.setMaxPitch(80);
    this.saved.push(() => map.setMaxPitch(ceiling));
    this.lineOpacity = map.getPaintProperty("lines", "line-opacity");
    // Ground lines step back where wires take over.
    paint("lines", "line-opacity", [
      "interpolate",
      ["linear"],
      ["zoom"],
      nearZoom,
      map.getPaintProperty("lines", "line-opacity"),
      14.5,
      0.22,
    ]);
    paint("plants", "circle-opacity", 0.35);
    paint("plants", "circle-stroke-width", 0);
    if (this.elevation) {
      this.group();
      maplibregl.addProtocol("elevation", protocol(this.elevation));
      const source = {
        type: "raster-dem" as const,
        tiles: ["elevation://{z}/{x}/{y}"],
        tileSize: 256,
        maxzoom: 10,
        bounds: this.bounds,
        encoding: "terrarium" as const,
      };
      map.addSource("ground", source);
      map.addSource("shade", source);
      map.setLayoutProperty("relief", "visibility", "none");
      this.saved.push(() =>
        map.setLayoutProperty("relief", "visibility", "visible"),
      );
      // Land beyond the terrain, and a lift that sets Texas apart.
      for (const [layer, name] of [
        ["water", "background-color"],
        ["land", "fill-color"],
        ["land", "fill-opacity"],
        ["region", "fill-color"],
        ["region", "fill-opacity"],
      ])
        paint(layer, name, map.getPaintProperty(layer, name as never));
      map.addLayer(
        { id: "tint", type: "color-relief", source: "shade" },
        "region",
      );
      map.addLayer(
        {
          id: "hills",
          type: "hillshade",
          source: "shade",
          paint: { "hillshade-illumination-anchor": "map" },
        },
        "region",
      );
      map.setTerrain({ source: "ground", exaggeration: relief });
      this.climb();
      this.saved.push(() => {
        map.setTerrain(null);
        for (const layer of ["hills", "tint"]) map.removeLayer(layer);
        for (const s of ["ground", "shade"]) map.removeSource(s);
        maplibregl.removeProtocol("elevation");
      });
    }
    this.saved.push(() => {
      map.setSky(undefined as never);
      map.setLight({});
    });
  }

  /**
   * Keep the camera above ground while it flies. MapLibre 5.24 works out the
   * height of the land on every frame, then overwrites it with the height at
   * takeoff, which ends a flight to the High Plains underground.
   */
  private climb() {
    type Height = { elevation: number; setElevation(metres: number): void };
    const map = this.map as unknown as {
      transform: Height;
      _requestedCameraState?: Height;
      _elevationFreeze?: boolean;
      _updateElevation?: (progress: number) => void;
    };
    const update = map._updateElevation;
    if (!update) return;
    map._updateElevation = (progress) => {
      update.call(map, progress);
      map._requestedCameraState?.setElevation(map.transform.elevation);
    };
    const land = () => {
      map._elevationFreeze = false;
    };
    this.map.on("moveend", land);
    this.saved.push(() => {
      this.map.off("moveend", land);
      delete map._updateElevation;
    });
  }

  /**
   * Put flat layers together, below the markers. MapLibre drapes each unbroken
   * run of them over terrain as one texture per tile and caches only 30, so
   * interleaved layers would be redrawn on every frame.
   */
  private group() {
    const map = this.map,
      order = map.getLayersOrder();
    for (const name of order)
      if (!draped.has(map.getLayer(name)!.type)) map.moveLayer(name);
    this.saved.push(() => {
      for (let i = order.length - 1; i >= 0; i--)
        if (map.getLayer(order[i])) map.moveLayer(order[i], order[i + 1]);
    });
  }

  /** Stand mapped equipment in for the illustrative layouts. */
  addStructures(structures: Structures) {
    let total = 0;
    const lines = this.grid.layers.lines;
    const first = new Uint32Array(lines.length);
    lines.forEach((f, i) => {
      first[i] = total;
      if (f.geometry.type === "LineString")
        total += f.geometry.coordinates.length;
    });
    this.mapped = structures;
    // Shapes belong to one map file. Ignore them beside any other.
    if (total === structures.codes.length) this.firstVertex = first;
    this.buildClose(true);
    this.map.triggerRepaint();
  }

  /**
   * The largest wind or solar plant whose equipment is mapped, and a piece near
   * the middle of it. A bigger plant may exist without any of it mapped.
   */
  showcase(type: "wind" | "solar") {
    const ranked = this.columns
      .filter((c) => c.kind === type)
      .sort((a, b) => b.feature.properties!.mw - a.feature.properties!.mw);
    for (const { feature } of ranked) {
      if (feature.geometry.type !== "Point") continue;
      const [lng, lat] = feature.geometry.coordinates;
      const near =
        (type === "wind"
          ? this.mapped?.turbines({ lng, lat }, 9000, 24)
          : this.mapped?.panels({ lng, lat }, 2500, 600)) ?? [];
      if (near.length < (type === "wind" ? 24 : 600)) continue;
      const middle = (key: "lng" | "lat") =>
        near.map((t) => t[key]).sort((a, b) => a - b)[near.length >> 1];
      const x = middle("lng"),
        y = middle("lat");
      const far = (t: { lng: number; lat: number }) =>
        Math.hypot((t.lng - x) * Math.cos((y * Math.PI) / 180), t.lat - y);
      // Aim at something. The exact middle can be an empty field.
      const aim = near.reduce((a, b) => (far(b) < far(a) ? b : a));
      return { feature, at: [aim.lng, aim.lat] as [number, number] };
    }
  }

  /** Lay packed satellite tiles over the tinted ground. */
  addPhoto(name: string, tiles: Tiles, minzoom: number, maxzoom: number) {
    if (this.dead) return;
    const map = this.map;
    maplibregl.addProtocol(name, imagery(tiles));
    map.addSource(name, {
      type: "raster",
      tiles: [name + "://{z}/{x}/{y}"],
      tileSize: 256,
      bounds: this.bounds,
      minzoom,
      maxzoom,
    });
    map.addLayer(
      {
        id: name,
        type: "raster",
        source: name,
        paint: { "raster-fade-duration": this.still ? 0 : 300 },
      },
      map.getLayer("hills") ? "hills" : "region",
    );
    this.photos.add(name);
    // Wires stand over the imagery, so their ground line can nearly vanish.
    map.setPaintProperty("lines", "line-opacity", [
      "interpolate",
      ["linear"],
      ["zoom"],
      nearZoom,
      this.lineOpacity,
      14.5,
      0.06,
    ] as never);
    this.saved.push(() => {
      map.removeLayer(name);
      map.removeSource(name);
      maplibregl.removeProtocol(name);
    });
    this.lit = undefined;
    map.triggerRepaint();
  }

  /** Moves the sun to where it stands at a time. */
  shine(at: number) {
    const { lng, lat } = this.map.getCenter();
    this.target = sun(at, lng, lat);
    if (this.still || this.lit === undefined) this.sun = { ...this.target };
    this.map.triggerRepaint();
  }

  update(state: State) {
    this.state = state;
    const wind = share(state.feeds.fuel?.series, state.at, 0, this.oldest),
      solar = share(state.feeds.fuel?.series, state.at, 1, this.oldest);
    this.columns.forEach((c, i) => {
      const s = c.kind === "wind" ? wind : c.kind === "solar" ? solar : null;
      const color = c.color.clone().multiplyScalar(s == null ? 0.9 : 0.35 + s);
      if (c.ref === state.ref) color.set("#ffffff");
      this.shafts.setColorAt(i, color);
    });
    if (this.shafts.instanceColor) this.shafts.instanceColor.needsUpdate = true;
    this.drawBeams();
    this.drawnZoom = -1;
    this.buildClose(true);
    this.map.triggerRepaint();
  }

  private drawBeams() {
    free(this.beams);
    const s = this.state!;
    if (!s.view.prices) return;
    for (const zone of zones) {
      const b = beam(priceAt(s.feeds.prices?.series, s.at, zone)[0]);
      if (!b) continue;
      const [lng, lat] = anchors[zone];
      const at = this.place(this.wideOrigin, lng, lat);
      for (const [width, strength] of [
        [11, 0.35],
        [3.2, 0.9],
      ]) {
        const mesh = new Mesh(
          shaft(24, 1, 0, true),
          new MeshBasicMaterial({
            color: b.color,
            vertexColors: true,
            transparent: true,
            opacity: strength,
            blending: AdditiveBlending,
            depthWrite: false,
            side: DoubleSide,
          }),
        );
        mesh.position.set(at.x, at.y, at.z);
        mesh.userData = { width, pixels: b.pixels };
        mesh.frustumCulled = false;
        this.beams.add(mesh);
      }
    }
  }

  private follow = () => {
    this.buildClose(false);
  };

  /** Rebuild wires, structures and sites once the visitor leaves the last set. */
  private buildClose(force: boolean) {
    const zoom = this.map.getZoom(),
      { lng, lat } = this.map.getCenter();
    if (!this.state || zoom < nearZoom) {
      if (this.closeOrigin) this.clearClose();
      return;
    }
    const radius = zoom < 13.5 ? 14000 : zoom < 14.5 ? 9000 : 6000;
    const o = this.closeOrigin;
    const moved = o
      ? Math.hypot(...mercator(lng, lat).map((v, i) => v - [o.x, o.y][i])) /
        o.scale
      : Infinity;
    if (!force && o?.radius === radius && moved < radius * 0.3) return;
    this.clearClose();
    const origin = { ...originAt(lng, lat), lng, lat, radius };
    this.closeOrigin = origin;
    const { view, kv, tech } = this.state;
    if (view.lines) this.addLines(origin, kv);
    this.addSites(origin, view, tech);
    this.lightClose();
  }

  /** Add many copies of one part, each with a shadow on the ground. */
  private stand(mesh: InstancedMesh, list: Instance[], shaded = list.length) {
    const m = new Matrix4();
    list.forEach(({ at, turn, size }, i) =>
      mesh.setMatrixAt(i, m.compose(at, turn, size)),
    );
    mesh.frustumCulled = false;
    this.close.add(mesh);
    const shadow = new InstancedMesh(mesh.geometry, this.shade, shaded);
    shadow.frustumCulled = false;
    this.shadows.add(shadow);
    const cast = {
      mesh,
      shadow,
      base: list.slice(0, shaded).map((l) => l.base),
    };
    this.casts.push(cast);
    return cast;
  }

  private addLines(o: Close, minimum: number) {
    const all = this.grid.layers.lines;
    this.lines ??= structures.index(all);
    const ids = structures
      .near(this.lines, all, [o.lng, o.lat], o.radius)
      .filter((i) => (all[i].properties?.kv ?? 0) >= minimum);
    const first = this.firstVertex,
      codes = this.mapped?.codes;
    const code = (line: number, n: number) =>
      first && codes ? codes[first[line] + n] : 0;
    const list = structures.towers(
      all,
      ids,
      [o.lng, o.lat],
      o.radius,
      6000,
      code,
    );
    // Mapped gantries stand inside yards. Other close points are equipment.
    for (const t of list) if (t.code === 5) t.yard = false;
    const standing = new Map(list.map((t) => [t.lng + "," + t.lat, t]));
    const groups = new Map<structures.Spec, structures.Tower[]>();
    for (const t of list) {
      if (t.yard) continue;
      const s = structures.support(t.kv, t.code);
      const set = groups.get(s);
      if (set) set.push(t);
      else groups.set(s, [t]);
    }
    for (const [s, set] of groups)
      for (const far of [false, true]) {
        const some = set.filter((t) => t.distance >= detailed === far);
        if (!some.length) continue;
        const mesh = new InstancedMesh(
          tower(s, far),
          new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
          some.length,
        );
        this.stand(
          mesh,
          some.map((t) => {
            const p = this.place(o, t.lng, t.lat);
            return {
              at: new Vector3(p.x, p.y, p.z),
              turn: spin(-t.bearing),
              size: new Vector3(1, 1, 1),
              base: p.z,
            };
          }),
          // Distant shadows are too thin to see.
          far ? 0 : some.length,
        );
      }
    const positions: number[] = [],
      colors: number[] = [];
    const color = new Color();
    const day = daylight(this.sun);
    for (const i of ids) {
      const f = all[i];
      if (f.geometry.type !== "LineString") continue;
      const path = f.geometry.coordinates;
      const kv = f.properties?.kv ?? 0;
      // Aluminium, with a hint of the voltage color.
      color.set(mix(lineColor(kv), day > 0.3 ? "#d9dcda" : "#8b9aa2", 0.82));
      const supports = path.map(([x, y]) => standing.get(x + "," + y));
      const pairs = supports.filter(
        (t) =>
          t && !t.yard && structures.support(t.kv, t.code).wires.length > 3,
      ).length;
      const circuits = pairs * 2 > supports.filter((t) => t && !t.yard).length;
      const count = circuits ? 6 : 3;
      const size = structures.spec(kv);
      const ends = path.map(([x, y], n) => {
        const t = supports[n];
        if (!t) return null;
        const p = this.place(o, x, y);
        const a = this.place(o, ...pair(path[Math.max(0, n - 1)])),
          b = this.place(o, ...pair(path[Math.min(path.length - 1, n + 1)]));
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const east = (b.y - a.y) / length,
          north = -(b.x - a.x) / length;
        // Yard points take the wires down to equipment height.
        if (t.yard)
          return Array.from({ length: count }, (_, w): Point3 => {
            const side = ((w % 3) - 1) * 4;
            return [p.x + east * side, p.y + north * side, p.z + 9];
          });
        const s = structures.support(t.kv, t.code);
        const wires = structures
          .attach(s, count)
          .map(([side, h]): Point3 => [
            p.x + east * side * s.arm,
            p.y + north * side * s.arm,
            p.z +
              h * s.height +
              (s.form === "wood" ? 0.5 : -structures.drop(s)),
          ]);
        // The lightning wire runs along the top.
        if (s.form !== "wood") wires.push([p.x, p.y, p.z + s.height]);
        return wires;
      });
      for (let n = 1; n < ends.length; n++) {
        const from = ends[n - 1],
          to = ends[n];
        if (!from || !to) continue;
        from.forEach((a, w) => {
          const b = to[w];
          if (!b) return;
          const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
          const sag = Math.min(length * 0.03, size.height * 0.3);
          const wire = structures.span(a, b, sag, length < 80 ? 2 : 8);
          for (let k = 1; k < wire.length; k++) {
            positions.push(...wire[k - 1], ...wire[k]);
            // Fade toward the edge of the drawn area.
            for (const [x, y] of [wire[k - 1], wire[k]])
              colors.push(
                color.r,
                color.g,
                color.b,
                0.62 *
                  (1 -
                    smooth(o.radius * 0.1, o.radius * 0.95, Math.hypot(x, y))),
              );
          }
        });
      }
    }
    if (!positions.length) return;
    const g = new BufferGeometry();
    g.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(positions), 3),
    );
    g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 4));
    const wires = new LineSegments(
      g,
      new LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
      }),
    );
    wires.frustumCulled = false;
    this.close.add(wires);
  }

  private addSites(o: Close, view: Layers, tech: string) {
    const found = new Map<Part, Instance[]>();
    const stand = (
      { lng, lat }: { lng: number; lat: number },
      layout: Placed[],
      bearing = 0,
    ) => {
      const site = this.place(o, lng, lat);
      const metre = 360 * o.scale,
        turn = bearing ? spin(-bearing) : level,
        c = Math.cos(bearing),
        s = Math.sin(bearing);
      for (const { part, at, size } of layout) {
        const x = at[0] * c + at[1] * s,
          y = at[1] * c - at[0] * s;
        // Large sites spread over uneven ground.
        const base = this.ground(
          lng + x * metre,
          lat + y * metre * Math.cos((lat * Math.PI) / 180),
        );
        const list = found.get(part) ?? [];
        list.push({
          at: new Vector3(site.x + x, site.y + y, base + at[2]),
          turn,
          size: new Vector3(...size),
          base,
        });
        found.set(part, list);
      }
    };
    const mapped = this.mapped,
      radius = o.radius;
    const inside = (f: Feature) => {
      if (f.geometry.type !== "Point") return null;
      const [lng, lat] = f.geometry.coordinates;
      const [x, y] = mercator(lng, lat);
      return Math.hypot(x - o.x, y - o.y) / o.scale > radius
        ? null
        : { lng, lat };
    };
    const shows = (type: string) => !tech || kind([tech]) === type;
    const bearing: number[] = [];
    if (view.plants) {
      let reactor = false;
      for (const c of this.columns) {
        const at = inside(c.feature);
        if (!at || (tech && !c.tech.includes(tech))) continue;
        if (c.kind === "nuclear") reactor = true;
        // Draw a stand-in only where nothing is mapped nearby.
        const real =
          c.kind === "wind"
            ? mapped?.turbines(at, 9000, 1)
            : c.kind === "solar"
              ? mapped?.panels(at, 3000, 1)
              : c.kind === "battery" || c.kind === "hydro"
                ? undefined
                : mapped?.buildings(at, 1200, 1);
        if (!real?.length) stand(at, arrange(c.kind, c.feature.properties!.mw));
      }
      bearing.push(...(found.get("panel") ?? []).map(() => 0));
      if (mapped) {
        if (shows("wind"))
          for (const t of mapped.turbines(o, radius))
            stand(t, turbine([0, 0, 0], t.hub, t.rotor));
        if (shows("solar"))
          for (const p of mapped.panels(o, Math.min(radius, 5000))) {
            // Keep the local x axis pointing east or south.
            const b = p.bearing > Math.PI / 2 ? p.bearing - Math.PI : p.bearing;
            stand(
              p,
              [{ part: "panel", at: [0, 0, 2], size: [p.short, p.long, 1] }],
              b,
            );
            bearing.push(b);
          }
        this.addBlocks(o, mapped);
        for (const t of mapped.rounds(o, radius)) {
          const high = t.cooling
            ? 14
            : Math.max(5, Math.min(15, t.radius * 1.3));
          stand(t, [
            { part: "tank", at: [0, 0, 0], size: [t.radius, t.radius, high] },
          ]);
        }
        for (const u of mapped.units(o, radius)) {
          if (u.kind === "nuclear" && reactor)
            stand(u, [
              { part: "tank", at: [0, 0, 0], size: [22, 22, 38] },
              { part: "cap", at: [0, 0, 38], size: [22, 22, 20] },
            ]);
          if (u.kind === "coal")
            stand(u, [{ part: "stack", at: [0, 55, 0], size: [5, 5, 140] }]);
          if (u.kind === "gas")
            stand(u, [{ part: "stack", at: [0, 0, 0], size: [2.8, 2.8, 42] }]);
        }
      }
    }
    if (view.stations) {
      const yards = mapped?.yards(o, radius) ?? [],
        voltage = new Map<(typeof yards)[number], number>();
      const metre = 111320 * Math.cos((o.lat * Math.PI) / 180);
      for (const f of this.grid.layers.stations) {
        const at = inside(f);
        if (!at) continue;
        const kv = f.properties?.kv ?? 0;
        const home = yards.find(
          (y) =>
            Math.hypot((y.lng - at.lng) * metre, (y.lat - at.lat) * 111320) <
            Math.max(40, y.short / 2),
        );
        if (home) voltage.set(home, Math.max(kv, voltage.get(home) ?? 0));
        else stand(at, yard(kv));
      }
      for (const y of yards)
        stand(y, bays(y.long, y.short, voltage.get(y) ?? 0), y.bearing);
      for (const t of mapped?.transformers(o, radius) ?? [])
        stand(t, [{ part: "transformer", at: [0, 0, 0], size: [1, 1, 1] }]);
    }
    for (const [part, list] of found) {
      const mesh = new InstancedMesh(
        parts[part].make(),
        new MeshLambertMaterial({ color: parts[part].color, side: DoubleSide }),
        list.length,
      );
      // The gravel pad lies on the ground.
      const cast = this.stand(mesh, list, part === "pad" ? 0 : undefined);
      if (part === "rotor") this.rotors = { cast, list };
      if (part === "panel") this.panels = { cast, list, bearing };
    }
    const hubs = found.get("nacelle");
    if (hubs) {
      const g = new BufferGeometry().setFromPoints(
        hubs.map(({ at }) => new Vector3(at.x, at.y, at.z + 5)),
      );
      this.beacons = new Points(
        g,
        new PointsMaterial({
          color: "#ff3a2f",
          size: 3 * devicePixelRatio,
          sizeAttenuation: false,
          transparent: true,
          depthWrite: false,
        }),
      );
      this.beacons.frustumCulled = false;
      this.close.add(this.beacons);
    }
    this.tilt();
  }

  /** Mapped footprints, raised to a recorded or typical height. */
  private addBlocks(o: Close, mapped: Structures) {
    const list = mapped.buildings(o, o.radius).map((b) => {
      const ring = b.ring.map(([lng, lat]): [number, number] => {
        const p = this.place(o, lng, lat);
        return [p.x, p.y];
      });
      const area = Math.abs(
        ring.reduce((sum, [x, y], i) => {
          const [u, v] = ring[(i + 1) % ring.length];
          return sum + (x * v - u * y) / 2;
        }, 0),
      );
      return {
        ring,
        base: this.ground(b.lng, b.lat),
        height: b.height || (area > 2500 ? 16 : area > 600 ? 9 : 5),
      };
    });
    if (!list.length) return;
    const geometry = blocks(list);
    const mesh = new Mesh(
      geometry,
      new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    );
    const flat = new BufferGeometry();
    flat.setAttribute("position", geometry.getAttribute("position").clone());
    const shadow = new Mesh(flat, this.shade);
    mesh.frustumCulled = shadow.frustumCulled = false;
    this.close.add(mesh);
    this.shadows.add(shadow);
    this.solids = {
      shadow,
      base: geometry.getAttribute("base").array as Float32Array,
    };
    this.solids.shadow.userData.from = geometry.getAttribute("position");
  }

  /** Single-axis trackers follow the sun, stowed flat at night. */
  private tilt() {
    if (!this.panels) return;
    const [east, , high] = direction(this.sun);
    const tracking =
      this.sun.elevation > 0
        ? Math.max(-0.9, Math.min(0.9, Math.atan2(east, Math.max(0.05, high))))
        : 0;
    const { cast, list, bearing } = this.panels,
      m = new Matrix4(),
      lean = new Quaternion();
    list.forEach(({ at, turn, size }, i) => {
      // Rows that run east to west are fixed and face south.
      const fixed = Math.abs(Math.sin(bearing[i])) > 0.5;
      const angle = fixed ? 0.42 * Math.sign(bearing[i]) : tracking;
      lean.setFromEuler(new Euler(0, angle, 0)).premultiply(turn);
      cast.mesh.setMatrixAt(i, m.compose(at, lean, size));
    });
    cast.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Slope of a shadow on level ground: metres east and north per metre up. */
  private slope() {
    const [x, y, z] = direction(this.sun);
    const up = Math.max(0.17, z);
    return [-x / up, -y / up] as const;
  }
  private flatten({ mesh, shadow, base }: Cast) {
    const [x, y] = this.slope(),
      m = new Matrix4(),
      cast = new Matrix4();
    base.forEach((z, i) => {
      mesh.getMatrixAt(i, m);
      cast.set(1, 0, x, -x * z, 0, 1, y, -y * z, 0, 0, 0, z + 0.4, 0, 0, 0, 1);
      shadow.setMatrixAt(i, cast.multiply(m));
    });
    shadow.instanceMatrix.needsUpdate = true;
  }
  private castShadows() {
    const strength =
      0.46 * smooth(1, 9, this.sun.elevation) * daylight(this.sun);
    this.shade.opacity = strength;
    if (strength < 0.01) return;
    for (const cast of this.casts) this.flatten(cast);
    if (!this.solids) return;
    const { shadow, base } = this.solids,
      [x, y] = this.slope();
    const from = shadow.userData.from as BufferAttribute,
      to = shadow.geometry.getAttribute("position");
    base.forEach((ground, i) => {
      const z = Math.max(0, from.getZ(i) - ground);
      to.setXYZ(i, from.getX(i) + x * z, from.getY(i) + y * z, ground + 0.4);
    });
    to.needsUpdate = true;
  }

  private clearClose() {
    for (const scene of [this.shadows, this.close])
      for (const child of [...scene.children])
        if (!("isLight" in child)) {
          scene.remove(child);
          release(child as Mesh);
        }
    this.casts = [];
    this.rotors = this.panels = this.closeOrigin = undefined;
    this.solids = this.beacons = undefined;
  }

  private lightClose() {
    const day = daylight(this.sun);
    const low = 1 - smooth(4, 30, this.sun.elevation);
    const [x, y, z] = direction(this.sun);
    for (const { sun: key, fill } of this.lights) {
      // A dim, high moon keeps shapes readable after dark.
      if (day > 0.15) key.position.set(x, y, Math.max(z, 0.08));
      else key.position.set(-0.4, -0.5, 0.8);
      key.color.set(day > 0.15 ? mix("#ffffff", "#ffb36b", low) : "#9cc4ff");
      key.intensity = 0.9 + 2 * day;
      fill.color.set(mix("#6f93b8", "#dfeeff", day));
      fill.intensity = 0.9 + 0.9 * day;
    }
    this.castShadows();
  }

  private lightMap() {
    const day = daylight(this.sun);
    this.tilt();
    this.lightClose();
    const map = this.map;
    const dusk =
      smooth(-8, 0, this.sun.elevation) *
      (1 - smooth(6, 22, this.sun.elevation));
    const sky = mix(mix("#050b16", "#4d93cf", day), "#51507f", dusk * 0.6);
    const horizon = mix(mix("#0d2230", "#c4def0", day), "#ff9d5c", dusk * 0.8);
    map.setSky({
      "sky-color": sky,
      "horizon-color": horizon,
      "fog-color": mix(mix("#08151c", "#a9c6d4", day), "#c98a68", dusk * 0.5),
      "sky-horizon-blend": 0.7,
      "horizon-fog-blend": 0.7,
      "fog-ground-blend": 0.72,
      "atmosphere-blend": 0,
    });
    map.setLight({
      anchor: "map",
      position: [
        1.5,
        this.sun.azimuth,
        90 - Math.max(8, Math.min(88, this.sun.elevation)),
      ],
      color: mix("#8fb4e8", mix("#ffffff", "#ffbe86", dusk), day),
      intensity: 0.25 + 0.3 * day,
    });
    for (const name of this.photos) {
      map.setPaintProperty(name, "raster-brightness-max", 0.2 + 0.72 * day);
      map.setPaintProperty(name, "raster-saturation", -0.24 - 0.3 * (1 - day));
      map.setPaintProperty(name, "raster-contrast", 0.1);
    }
    if (!this.elevation) return;
    const ramp = [
      [0, "#040d14", "#123d52"],
      [1.5, "#040d14", "#123d52"],
      [4, "#0a1c1a", "#24503f"],
      [250, "#0d231d", "#355f42"],
      [800, "#142b22", "#6b7148"],
      [1500, "#22362b", "#93805a"],
      [2600, "#3c4c43", "#c2b69f"],
    ] as const;
    // Behind real imagery, the tint only frames the state.
    const lift = this.photos.size ? 0.38 : 0.85;
    const shade = ([, night, noon]: (typeof ramp)[number]) =>
      mix(night, noon, day * lift);
    map.setPaintProperty("water", "background-color", shade(ramp[0]));
    map.setPaintProperty("land", "fill-color", shade(ramp[2]));
    map.setPaintProperty("land", "fill-opacity", 1);
    map.setPaintProperty(
      "region",
      "fill-color",
      mix("#2a7a62", "#e8f3c8", day),
    );
    map.setPaintProperty("region", "fill-opacity", this.photos.size ? 0 : 0.16);
    map.setPaintProperty("tint", "color-relief-color", [
      "interpolate",
      ["linear"],
      ["elevation"],
      ...ramp.flatMap((stop) => [stop[0], shade(stop)]),
    ] as never);
    map.setPaintProperty(
      "hills",
      "hillshade-illumination-direction",
      Math.round(day > 0.15 ? this.sun.azimuth : 315) % 360,
    );
    map.setPaintProperty("hills", "hillshade-exaggeration", 0.35 + 0.3 * day);
    map.setPaintProperty(
      "hills",
      "hillshade-highlight-color",
      mix("#3f6a66", mix("#e9edc8", "#ffbf87", dusk), day),
    );
    map.setPaintProperty("hills", "hillshade-shadow-color", "#02080b");
  }

  /** Metres per screen pixel at the map centre, in scene units. */
  private pixel() {
    return 1 / (512 * 2 ** this.map.getZoom() * this.wideOrigin.scale);
  }
  private drawColumns(rise: number) {
    const s = this.state!;
    const zoom = this.map.getZoom(),
      px = this.pixel();
    const fade = 1 - smooth(nearZoom - 1, nearZoom, zoom);
    const width = (1.5 + smooth(5, 9, zoom) * 3) * px * fade;
    const m = new Matrix4(),
      turn = new Quaternion();
    this.columns.forEach((c, i) => {
      const on = s.view.plants && (!s.tech || c.tech.includes(s.tech));
      const w = on ? width : 0;
      m.compose(
        new Vector3(c.x, c.y, c.z),
        turn,
        new Vector3(w, w, on ? Math.max(1, c.pixels * px * rise * fade) : 0),
      );
      this.shafts.setMatrixAt(i, m);
    });
    this.shafts.instanceMatrix.needsUpdate = true;
    for (const b of this.beams.children) {
      const w = b.userData.width * px * Math.max(0.001, fade);
      b.scale.set(w, w, b.userData.pixels * px * rise * Math.max(0.001, fade));
    }
  }

  private render({ defaultProjectionData }: CustomRenderMethodInput) {
    if (!this.renderer || !this.state || this.dead) return;
    const now = performance.now(),
      step = Math.min(100, now - (this.last || now));
    this.last = now;
    const age = this.still ? 1 : Math.min(1, (now - this.born - 700) / 1800);
    const rise = age <= 0 ? 0.001 : 1 - (1 - age) ** 3;
    const zoom = this.map.getZoom();
    if (age < 1 || Math.abs(zoom - this.drawnZoom) > 0.01) {
      this.drawColumns(rise);
      this.drawnZoom = age < 1 ? -1 : zoom;
    }
    // Ease the sun between intervals.
    const turn = ((this.target.azimuth - this.sun.azimuth + 540) % 360) - 180;
    const climb = this.target.elevation - this.sun.elevation;
    const setting = Math.hypot(turn, climb) > 0.05;
    if (setting) {
      const k = 1 - Math.exp(-step / 260);
      this.sun.azimuth = (this.sun.azimuth + turn * k + 360) % 360;
      this.sun.elevation += climb * k;
    }
    const mark = this.sun.elevation * 1000 + this.sun.azimuth;
    // Style edits during a frame would restart it, so they wait for the next.
    if (
      this.lit === undefined ||
      Math.abs(mark - this.lit) > 400 ||
      (!setting && mark !== this.lit)
    ) {
      this.lit = mark;
      queueMicrotask(() => !this.dead && this.lightMap());
    }
    if (this.rotors) {
      const s =
        share(this.state.feeds.fuel?.series, this.state.at, 0, this.oldest) ??
        0.5;
      const m = new Matrix4(),
        turned = new Quaternion();
      const angle = this.still ? 0.4 : (now / 1000) * (0.5 + 1.3 * s);
      const { cast, list } = this.rotors;
      list.forEach(({ at, size }, i) => {
        turned.setFromEuler(new Euler(0, angle + i * 1.7, 0));
        cast.mesh.setMatrixAt(i, m.compose(at, turned, size));
      });
      cast.mesh.instanceMatrix.needsUpdate = true;
      if (this.shade.opacity > 0.01) this.flatten(cast);
    }
    if (this.beacons) {
      // Aviation lights flash together after dark.
      const dark = 1 - smooth(0.1, 0.5, daylight(this.sun));
      const on = this.still || now % 2400 < 1100 ? 1 : 0.12;
      (this.beacons.material as PointsMaterial).opacity = dark * on;
      this.beacons.visible = dark > 0.02;
    }
    const main = new Matrix4().fromArray(
      defaultProjectionData.mainMatrix as number[],
    );
    const vertical =
      1 /
      (circumference * Math.cos((this.map.getCenter().lat * Math.PI) / 180));
    const project = (o: Origin) =>
      main
        .clone()
        .multiply(new Matrix4().makeTranslation(o.x, o.y, 0))
        .multiply(new Matrix4().makeScale(o.scale, -o.scale, vertical));
    this.wideMatrix = project(this.wideOrigin);
    this.renderer.resetState();
    if (zoom < nearZoom) this.draw(this.wide, this.wideMatrix);
    if (this.closeOrigin) {
      const near = project(this.closeOrigin);
      if (this.shade.opacity > 0.01) {
        this.renderer.clear(false, false, true);
        this.draw(this.shadows, near);
      }
      this.draw(this.close, near);
    }
    this.renderer.resetState();
    if (age < 1 || setting || (this.rotors && !this.still))
      this.map.triggerRepaint();
  }
  private draw(scene: Scene, matrix: Matrix4) {
    this.camera.projectionMatrix.copy(matrix);
    this.camera.projectionMatrixInverse.copy(matrix).invert();
    this.renderer!.render(scene, this.camera);
  }

  /** Find the column under a screen point. */
  pick(point: { x: number; y: number }) {
    const zoom = this.map.getZoom();
    if (!this.state?.view.plants || zoom >= nearZoom - 0.5) return;
    const { clientWidth: w, clientHeight: h } = this.map.getCanvas();
    const px = this.pixel();
    const screen = (x: number, y: number, z: number) => {
      const v = new Vector4(x, y, z, 1).applyMatrix4(this.wideMatrix);
      return v.w <= 0
        ? null
        : ([((v.x / v.w + 1) * w) / 2, ((1 - v.y / v.w) * h) / 2] as [
            number,
            number,
          ]);
    };
    const shown = this.columns.flatMap((c) => {
      if (this.state!.tech && !c.tech.includes(this.state!.tech)) return [];
      const base = screen(c.x, c.y, c.z),
        top = screen(c.x, c.y, c.z + c.pixels * px);
      return base && top ? [{ c, base, top }] : [];
    });
    return pickColumn(shown, [point.x, point.y], 5)?.c.feature;
  }

  dispose() {
    this.dead = true;
    this.map.off("move", this.follow);
    this.clearClose();
    this.shade.dispose();
    free(this.beams);
    release(this.shafts);
    // The map itself may already be gone.
    if (!this.map.style || !this.map.getLayer(id)) return;
    this.map.removeLayer(id);
    for (const undo of this.saved.reverse()) undo();
  }
}
const pair = (p: number[]) => [p[0], p[1]] as const;
function release(mesh: Mesh) {
  mesh.geometry.dispose();
  (mesh.material as MeshBasicMaterial).dispose();
  if (mesh instanceof InstancedMesh) mesh.dispose();
}
function free(group: Group) {
  for (const child of [...group.children]) {
    group.remove(child);
    release(child as Mesh);
  }
}
