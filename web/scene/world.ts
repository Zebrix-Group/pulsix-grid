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
  Euler,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  Scene,
  Vector3,
  Vector4,
  WebGLRenderer,
} from "three";
import { priceAt, zones, type Feeds, type Grid } from "../model.ts";
import { anchors, type Layers } from "../map.ts";
import { arrange, parts, shaft, tower, yard, type Part } from "./models.ts";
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
import {
  bounds,
  mercator,
  protocol,
  relief,
  type Elevation,
} from "./terrain.ts";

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
const circumference = 40075016.686;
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
  private still: boolean;
  private renderer?: WebGLRenderer;
  private camera = new Camera();
  private wide = new Scene();
  private close = new Scene();
  private wideOrigin: Origin;
  private closeOrigin?: Origin & { lng: number; lat: number; radius: number };
  private columns: Column[];
  private shafts: InstancedMesh;
  private beams = new Group();
  private lights: { sun: DirectionalLight; fill: AmbientLight }[] = [];
  private wideMatrix = new Matrix4();
  private lines?: Map<number, number[]>;
  private rotors?: { mesh: InstancedMesh; at: Vector3[] };
  private panels?: { mesh: InstancedMesh; at: Vector3[]; size: Vector3[] };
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
  ) {
    this.map = map;
    this.grid = grid;
    this.elevation = elevation;
    this.still = still;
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
      maplibregl.addProtocol("elevation", protocol(this.elevation));
      const source = {
        type: "raster-dem" as const,
        tiles: ["elevation://{z}/{x}/{y}"],
        tileSize: 256,
        maxzoom: 10,
        bounds,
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

  update(state: State) {
    this.state = state;
    const { lng, lat } = this.map.getCenter();
    this.target = sun(state.at, lng, lat);
    if (this.still || this.lit === undefined) this.sun = { ...this.target };
    const wind = share(state.feeds.fuel?.series, state.at, 0),
      solar = share(state.feeds.fuel?.series, state.at, 1);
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

  private addLines(o: NonNullable<World["closeOrigin"]>, minimum: number) {
    const all = this.grid.layers.lines;
    this.lines ??= structures.index(all);
    const ids = structures
      .near(this.lines, all, [o.lng, o.lat], o.radius)
      .filter((i) => (all[i].properties?.kv ?? 0) >= minimum);
    const list = structures.towers(all, ids, [o.lng, o.lat], o.radius, 6000);
    const standing = new Map(list.map((t) => [t.lng + "," + t.lat, t]));
    const groups = new Map<structures.Spec, structures.Tower[]>();
    for (const t of list) {
      if (t.yard) continue;
      const s = structures.spec(t.kv);
      groups.set(s, [...(groups.get(s) ?? []), t]);
    }
    const m = new Matrix4(),
      one = new Vector3(1, 1, 1);
    for (const [s, set] of groups) {
      const mesh = new InstancedMesh(
        tower(s),
        new MeshLambertMaterial({
          color: s.lattice ? "#c3d2cc" : "#a08d77",
          side: DoubleSide,
        }),
        set.length,
      );
      set.forEach((t, i) => {
        const p = this.place(o, t.lng, t.lat);
        m.compose(
          new Vector3(p.x, p.y, p.z),
          new Quaternion().setFromEuler(new Euler(0, 0, -t.bearing)),
          one,
        );
        mesh.setMatrixAt(i, m);
      });
      mesh.frustumCulled = false;
      this.close.add(mesh);
    }
    const positions: number[] = [],
      colors: number[] = [];
    const color = new Color();
    for (const i of ids) {
      const f = all[i];
      if (f.geometry.type !== "LineString") continue;
      const path = f.geometry.coordinates;
      const s = structures.spec(f.properties?.kv);
      color.set(lineColor(f.properties?.kv ?? 0));
      const ends = path.map(([x, y], n) => {
        const t = standing.get(x + "," + y);
        if (!t) return null;
        const p = this.place(o, x, y);
        const a = this.place(o, ...pair(path[Math.max(0, n - 1)])),
          b = this.place(o, ...pair(path[Math.min(path.length - 1, n + 1)]));
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const support = structures.spec(t.kv);
        // Yard points take the wires down to equipment height.
        if (t.yard)
          return s.wires.map(([side]): Point3 => [
            p.x + ((b.y - a.y) / length) * side * 4,
            p.y - ((b.x - a.x) / length) * side * 4,
            p.z + 12,
          ]);
        return s.wires.map(([side, h]): Point3 => [
          p.x + ((b.y - a.y) / length) * side * support.arm,
          p.y - ((b.x - a.x) / length) * side * support.arm,
          p.z + h * support.height,
        ]);
      });
      for (let n = 1; n < ends.length; n++) {
        const from = ends[n - 1],
          to = ends[n];
        if (!from || !to) continue;
        from.forEach((a, w) => {
          const length = Math.hypot(a[0] - to[w][0], a[1] - to[w][1]);
          const sag = Math.min(length * 0.03, s.height * 0.3);
          const wire = structures.span(a, to[w], sag, length < 80 ? 2 : 8);
          for (let k = 1; k < wire.length; k++) {
            positions.push(...wire[k - 1], ...wire[k]);
            // Fade toward the edge of the drawn area.
            for (const [x, y] of [wire[k - 1], wire[k]])
              colors.push(
                ...color.toArray(),
                0.85 *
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

  private addSites(
    o: NonNullable<World["closeOrigin"]>,
    view: Layers,
    tech: string,
  ) {
    const found = new Map<Part, { at: Vector3; size: Vector3 }[]>();
    const add = (f: Feature, layout: ReturnType<typeof arrange>) => {
      if (f.geometry.type !== "Point") return;
      const [lng, lat] = f.geometry.coordinates;
      const [mx, my] = mercator(lng, lat);
      if (Math.hypot(mx - o.x, my - o.y) / o.scale > o.radius) return;
      const site = this.place(o, lng, lat);
      const metre = 360 * o.scale;
      for (const { part, at, size } of layout) {
        // Large sites spread over uneven ground.
        const z = this.ground(
          lng + at[0] * metre,
          lat + at[1] * metre * Math.cos((lat * Math.PI) / 180),
        );
        const list = found.get(part) ?? [];
        list.push({
          at: new Vector3(site.x + at[0], site.y + at[1], z + at[2]),
          size: new Vector3(...size),
        });
        found.set(part, list);
      }
    };
    if (view.plants)
      for (const c of this.columns)
        if (!tech || c.tech.includes(tech))
          add(c.feature, arrange(c.kind, c.feature.properties!.mw));
    if (view.stations)
      for (const f of this.grid.layers.stations) add(f, yard(f.properties?.kv));
    const m = new Matrix4();
    for (const [part, list] of found) {
      const mesh = new InstancedMesh(
        parts[part].make(),
        new MeshLambertMaterial({ color: parts[part].color, side: DoubleSide }),
        list.length,
      );
      list.forEach(({ at, size }, i) =>
        mesh.setMatrixAt(i, m.compose(at, new Quaternion(), size)),
      );
      mesh.frustumCulled = false;
      this.close.add(mesh);
      if (part === "rotor") this.rotors = { mesh, at: list.map((l) => l.at) };
      if (part === "panel")
        this.panels = {
          mesh,
          at: list.map((l) => l.at),
          size: list.map((l) => l.size),
        };
    }
    this.tilt();
  }

  /** Single-axis trackers follow the sun, stowed flat at night. */
  private tilt() {
    if (!this.panels) return;
    const [east, , high] = direction(this.sun);
    const angle =
      this.sun.elevation > 0
        ? Math.max(-0.9, Math.min(0.9, Math.atan2(east, Math.max(0.05, high))))
        : 0;
    const turn = new Quaternion().setFromEuler(new Euler(0, angle, 0));
    const { mesh, at, size } = this.panels,
      m = new Matrix4();
    at.forEach((p, i) => mesh.setMatrixAt(i, m.compose(p, turn, size[i])));
    mesh.instanceMatrix.needsUpdate = true;
  }

  private clearClose() {
    for (const child of [...this.close.children])
      if (!("isLight" in child)) {
        this.close.remove(child);
        release(child as Mesh);
      }
    this.rotors = this.panels = this.closeOrigin = undefined;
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
  }

  private lightMap() {
    const day = daylight(this.sun);
    this.lightClose();
    this.tilt();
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
    const shade = ([, night, noon]: (typeof ramp)[number]) =>
      mix(night, noon, day * 0.85);
    map.setPaintProperty("water", "background-color", shade(ramp[0]));
    map.setPaintProperty("land", "fill-color", shade(ramp[2]));
    map.setPaintProperty("land", "fill-opacity", 1);
    map.setPaintProperty(
      "region",
      "fill-color",
      mix("#2a7a62", "#e8f3c8", day),
    );
    map.setPaintProperty("region", "fill-opacity", 0.16);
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
      const s = share(this.state.feeds.fuel?.series, this.state.at, 0) ?? 0.5;
      const m = new Matrix4(),
        one = new Vector3(1, 1, 1);
      const spin = this.still ? 0.4 : (now / 1000) * (0.5 + 1.3 * s);
      this.rotors.at.forEach((p, i) =>
        this.rotors!.mesh.setMatrixAt(
          i,
          m.compose(
            p,
            new Quaternion().setFromEuler(new Euler(0, spin + i * 1.7, 0)),
            one,
          ),
        ),
      );
      this.rotors.mesh.instanceMatrix.needsUpdate = true;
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
    if (this.closeOrigin) this.draw(this.close, project(this.closeOrigin));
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
