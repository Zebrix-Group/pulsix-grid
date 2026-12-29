export type Sun = { azimuth: number; elevation: number };
const rad = Math.PI / 180;

/** Approximate solar position in degrees, azimuth clockwise from north. */
export function sun(at: number, lng: number, lat: number): Sun {
  const day = (at - Date.UTC(new Date(at).getUTCFullYear(), 0, 1)) / 86400000;
  const b = (360 / 365) * (day - 80) * rad;
  const equation =
    9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const hour = ((day % 1) * 360 - 180 + lng + equation / 4) * rad;
  const dec = 23.44 * rad * Math.sin(b);
  const y = lat * rad;
  const up =
    Math.sin(y) * Math.sin(dec) + Math.cos(y) * Math.cos(dec) * Math.cos(hour);
  const east = -Math.cos(dec) * Math.sin(hour);
  const north =
    Math.cos(y) * Math.sin(dec) - Math.sin(y) * Math.cos(dec) * Math.cos(hour);
  return {
    azimuth: (Math.atan2(east, north) / rad + 360) % 360,
    elevation: Math.asin(Math.max(-1, Math.min(1, up))) / rad,
  };
}

/** 0 at night, 1 in full day, eased through twilight. */
export function daylight({ elevation }: Sun) {
  const t = Math.max(0, Math.min(1, (elevation + 6) / 18));
  return t * t * (3 - 2 * t);
}

/** Unit vector toward the sun: east, north, up. */
export function direction({ azimuth, elevation }: Sun) {
  const h = Math.cos(elevation * rad);
  return [
    h * Math.sin(azimuth * rad),
    h * Math.cos(azimuth * rad),
    Math.sin(elevation * rad),
  ] as const;
}
