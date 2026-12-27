import texas from "../texas.json" with { type: "json" };
import midcontinent from "../miso.json" with { type: "json" };
import southwest from "../spp.json" with { type: "json" };

// A full page transition keeps feed, replay, WebGL and local imports isolated.
const requested =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("region");
export const region =
  requested === "miso" || requested === "spp" ? requested : "texas";
export const isMiso = region === "miso";
export const isSpp = region === "spp";
export const regional = isSpp || isMiso;
export const profile = isSpp ? southwest : isMiso ? midcontinent : texas;
export const stateCount =
  "states" in profile ? Object.keys(profile.states).length : 1;
export const weatherPath = "api/weather/" + (regional ? region + "/" : "");
export const market = profile.market;
export const spreadId = market.toLowerCase() + "-price-spread";
export function switchRegion(value: string) {
  const url = new URL(location.href);
  if (value === "miso" || value === "spp")
    url.searchParams.set("region", value);
  else url.searchParams.delete("region");
  location.assign(url);
}
