import type { Grid } from "./model.ts";

// IEM 4326 world file: pixel (0,0) centered on 126°W 50°N, 0.01° spacing.
// Preserve the strongest return in each 4×4 block (roughly 3–4 km).
export const width = 1500,
  height = 650,
  step = 300000;
export const strong = 14; // N0R palette: 0 missing, 1 = -30, each step +5 dBZ
export type Frame = { at: number; cells: Uint8Array };
export type Farm = {
  ref: string;
  name: string;
  region: string;
  solarMW: number;
  lon: number;
  lat: number;
  index: number;
};
export type Hit = Farm & { minutes: number; day: boolean; origin: number };
export function pool(raw: Uint8Array) {
  if (raw.length !== width * height * 16) throw Error("Invalid radar size");
  const cells = new Uint8Array(width * height);
  for (let i = 0; i < raw.length; i += 4) {
    const j = Math.floor(i / (width * 16)) * width + ((i / 4) % width);
    const peak = Math.max(raw[i], raw[i + 1], raw[i + 2], raw[i + 3]);
    if (peak > 22) throw Error("Unknown reflectivity bin");
    if (peak > cells[j]) cells[j] = peak;
  }
  return cells;
}
export function farms(grid: Grid) {
  const sites: Farm[] = [];
  for (const { geometry, properties: p } of grid.layers.plants) {
    if (
      geometry.type !== "Point" ||
      !p ||
      !Number.isFinite(p.solarMW) ||
      p.solarMW <= 0
    )
      continue;
    const [lon, lat] = geometry.coordinates;
    const x = Math.floor((lon + 126.005) * 25),
      y = Math.floor((50.005 - lat) * 25);
    if (x >= 0 && x < width && y >= 0 && y < height)
      sites.push({
        name: p.name,
        ref: p.ref,
        region: p.region,
        solarMW: p.solarMW,
        lon,
        lat,
        index: y * width + x,
      });
  }
  return sites;
}

export function sunHeight(at: number, lon: number, lat: number) {
  // Approximate solar elevation, including the equation of time. Exclude twilight.
  const day = (at - Date.UTC(new Date(at).getUTCFullYear(), 0, 1)) / 86400000;
  const r = Math.PI / 180,
    b = (360 / 365) * (day - 80) * r;
  const eq = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const h = ((day % 1) * 360 - 180 + lon + eq / 4) * r;
  const dec = 23.44 * r * Math.sin(b);
  return (
    Math.sin(lat * r) * Math.sin(dec) +
    Math.cos(lat * r) * Math.cos(dec) * Math.cos(h)
  );
}

export function daylight(at: number, lon: number, lat: number) {
  return sunHeight(at, lon, lat) > Math.sin(Math.PI / 36);
}

export function motion(previous: Frame, latest: Frame) {
  const gap = (latest.at - previous.at) / 60000;
  if (gap < 10 || gap > 15) return null;
  const before = previous.cells,
    now = latest.cells;
  const eta = new Uint8Array(now.length),
    origins = new Int32Array(now.length);
  // A bit per five-minute endpoint, so a departing cell releases its MW.
  // Unmatched echoes persist for this scenario only. ETA still requires motion.
  const footprint = new Uint8Array(now.length);
  const moved = new Uint8Array(now.length);
  let tracked = 0;
  // Match echo patterns independently in local tiles. Require several returns,
  // overlap in both directions and a plausible ground speed (≤120 km/h).
  for (let y = 0; y < height; y += 30)
    for (let x = 0; x < width; x += 30) {
      const pixels: number[] = [];
      const right = Math.min(width, x + 30),
        bottom = Math.min(height, y + 30);
      let cores = 0;
      for (let j = y; j < bottom; j++)
        for (let i = x; i < right; i++) {
          const p = j * width + i;
          if (now[p] >= 13) pixels.push(p);
          if (now[p] >= strong) cores++;
        }
      if (!cores || pixels.length < 8) continue;
      const kmX = 4.45 * Math.cos(((50 - (y + 15) / 25) * Math.PI) / 180);
      let score = 0,
        dx = 0,
        dy = 0,
        dist = Infinity;
      for (let v = -7; v <= 7; v++)
        for (let u = -11; u <= 11; u++) {
          const km = Math.hypot(u * kmX, v * 4.45);
          if (
            km > gap * 2 ||
            x - u < 0 ||
            y - v < 0 ||
            right - u > width ||
            bottom - v > height
          )
            continue;
          const offset = v * width + u;
          let overlap = 0;
          for (const p of pixels) if (before[p - offset] >= 13) overlap++;
          if (overlap < 6 || overlap < pixels.length * 0.45) continue;
          let total = 0;
          for (let j = y - v; j < bottom - v; j++)
            for (let i = x - u; i < right - u; i++)
              if (before[j * width + i] >= 13) total++;
          const dice = (2 * overlap) / (pixels.length + total);
          if (dice > score || (dice === score && km < dist)) {
            score = dice;
            dx = u;
            dy = v;
            dist = km;
          }
        }
      if (score < 0.55 || !dist) continue;
      tracked++;
      for (const p of pixels) {
        if (now[p] < strong) continue;
        moved[p] = 1;
        for (let m = 1; m <= 30; m++) {
          const a = (p % width) + Math.round((dx * m) / gap),
            b = Math.floor(p / width) + Math.round((dy * m) / gap);
          if (a < 0 || a >= width || b < 0 || b >= height) break;
          const q = b * width + a;
          if (m % 5 === 0) footprint[q] |= 1 << (m / 5 - 1);
          if (!eta[q] || m < eta[q]) {
            eta[q] = m;
            origins[q] = p;
          }
        }
      }
    }
  for (let p = 0; p < now.length; p++)
    if (now[p] >= strong && !moved[p]) footprint[p] |= 63;
  return { eta, origins, tracked, footprint };
}
export function outlook(frames: Frame[], clock: number) {
  const latest = frames.at(-1);
  if (!latest || clock - latest.at > 15 * 60000 || latest.at > clock)
    return null;
  const prev = frames.findLast((f) => f.at <= latest.at - 2 * step);
  return prev ? motion(prev, latest) : null;
}
export function exposure(
  sites: Farm[],
  frame: Frame,
  path: ReturnType<typeof motion>,
  sunOnly: boolean,
  clock = frame.at,
) {
  const hits: Hit[] = [];
  for (const site of sites) {
    const index = site.index;
    const observed = frame.cells[index] >= strong;
    const minutes = observed ? 0 : (path?.eta[index] ?? 0);
    const by = Math.ceil(minutes / 5) * 5;
    if (!observed && (!minutes || frame.at + by * 60000 <= clock)) continue;
    const day = daylight(frame.at + minutes * 60000, site.lon, site.lat);
    if (!sunOnly || day)
      hits.push({
        ...site,
        minutes: by,
        day,
        origin: minutes ? path!.origins[index] : index,
      });
  }
  return hits.sort((a, b) => a.minutes - b.minutes || b.solarMW - a.solarMW);
}
