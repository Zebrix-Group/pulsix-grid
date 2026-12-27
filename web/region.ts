import texas from "../texas.json" with { type: "json" };
import midcontinent from "../miso.json" with { type: "json" };

// A full page transition keeps feed, replay, WebGL and local imports isolated.
export const isMiso =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("region") === "miso";
export const profile = isMiso ? midcontinent : texas;
export const region = isMiso ? "miso" : "texas";
export const weatherPath = "api/weather/" + (isMiso ? "miso/" : "");
export const market = profile.market;
export const spreadId = market.toLowerCase() + "-price-spread";
export function switchRegion(value: string) {
  const url = new URL(location.href);
  if (value === "miso") url.searchParams.set("region", "miso");
  else url.searchParams.delete("region");
  location.assign(url);
}
