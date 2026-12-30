import texas from "../texas.json" with { type: "json" };
import miso from "../miso.json" with { type: "json" };
import spp from "../spp.json" with { type: "json" };
import pjm from "../pjm.json" with { type: "json" };
import caiso from "../caiso.json" with { type: "json" };
import nyiso from "../nyiso.json" with { type: "json" };
import isone from "../isone.json" with { type: "json" };
import alaska from "../alaska.json" with { type: "json" };
import hawaii from "../hawaii.json" with { type: "json" };
import markets from "../markets.json" with { type: "json" };

export { markets };
export type ISO = keyof typeof markets;
export const ids = Object.keys(markets) as ISO[];
/** States with maps and weather but no hourly reports or market prices. */
export const states = {
  alaska: { label: "Alaska" },
  hawaii: { label: "Hawaii" },
};
export type State = keyof typeof states;
export const profiles = {
  texas,
  miso,
  spp,
  pjm,
  caiso,
  nyiso,
  isone,
  alaska,
  hawaii,
};
export function parseRegion(value: string | null) {
  return value === "national"
    ? value
    : value && (Object.hasOwn(markets, value) || Object.hasOwn(states, value))
      ? (value as ISO | State)
      : "texas";
}
const older = ["ai", "carbon", "demo", "filing", "models", "radar", "utility"];
/** pulsixgrid.ai opens the whole country. Older links that name a view but no region mean Texas. */
export function requestedRegion(host: string, path: string, search: string) {
  const params = new URLSearchParams(search);
  const home = host === "pulsixgrid.ai" && path === "/";
  return parseRegion(
    params.get("region") ??
      (home && !older.some((key) => params.has(key)) ? "national" : null),
  );
}
// A full page transition keeps feed, replay, WebGL and local imports isolated.
export const region =
  typeof location === "undefined"
    ? "texas"
    : requestedRegion(location.hostname, location.pathname, location.search);
export const isMiso = region === "miso";
export const isSpp = region === "spp";
export const regional = region !== "texas";
/** No operator reports for this place, so there is nothing to poll or replay. */
export const unreported = Object.hasOwn(states, region);
export const hourly =
  unreported || ["pjm", "nyiso", "isone", "caiso"].includes(region);
export const profile = profiles[region === "national" ? "texas" : region];
export const stateCount =
  "states" in profile ? Object.keys(profile.states).length : 1;
/** State codes on this map. Empty for the national page, which favors none. */
export const localStates =
  region === "national"
    ? []
    : "states" in profile
      ? Object.keys(profile.states)
      : ["TX"];
export const weatherPath = "api/weather/" + (regional ? region + "/" : "");
export const market = region === "national" ? "National" : profile.market;
export const spreadId = market.toLowerCase() + "-price-spread";
export const carbonView =
  typeof location === "undefined"
    ? null
    : new URLSearchParams(location.search).get("carbon");
// Only opt-in pages can render in the homepage frame. Carry that flag across
// full-page transitions without leaking the previous view's filters.
export function gridHref(
  view: Record<string, string>,
  search = location.search,
  base = import.meta.env.BASE_URL,
) {
  const params = new URLSearchParams(view);
  if (new URLSearchParams(search).get("embed") === "1")
    params.set("embed", "1");
  else params.delete("embed");
  return params.size ? base + "?" + params.toString() : base;
}

/** The national page opens on the globe. Embedded frames stay light unless asked. */
export function opensGlobe(search: string) {
  const params = new URLSearchParams(search),
    view = params.get("view");
  return view === "3d" || (view !== "flat" && params.get("embed") !== "1");
}

export function switchRegion(value: string, carbonEnd?: number) {
  const url = new URL(location.href);
  if (carbonEnd !== undefined)
    url.searchParams.set("carbon", String(carbonEnd));
  else url.searchParams.delete("carbon");
  const next = parseRegion(value);
  url.searchParams.delete("radar");
  url.searchParams.delete("filing");
  url.searchParams.set("region", next);
  if (next === "national") {
    url.searchParams.delete("demo");
    url.searchParams.delete("isos");
    url.searchParams.delete("other");
  }
  location.assign(url);
}
