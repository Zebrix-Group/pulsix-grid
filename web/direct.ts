type Report<T> = {
  end: number | null;
  values: T | null;
  error: boolean;
  issue?: string;
};
type Prices = Record<string, number>;
type Reserve = {
  area: string;
  product: string;
  mw: number | null;
  price: number | null;
  required: number | null;
  shortagePricing?: boolean;
};
export type Snapshot = {
  market: string;
  access: "public" | "archive" | "restricted" | "credentials" | "account";
  checked: number;
  loginRejected?: boolean;
  rt: Report<Prices>;
  da: Report<Prices>;
  reserves: Report<Reserve[]>;
};
export function selection(data: Snapshot, location: string, area: string) {
  const { rt, da, reserves } = data;
  const paired = !rt.end || da.end === Math.ceil(rt.end / 3600000) * 3600000;
  const rows = reserves.values ?? [];
  const areas = [...new Set(rows.map((r) => r.area))].sort();
  const linked = data.market === "nyiso";
  const locations = [
    ...new Set([
      ...Object.keys(rt.values ?? {}),
      ...Object.keys(paired ? (da.values ?? {}) : {}),
      ...(linked ? areas : []),
    ]),
  ].sort();
  const preferred: Record<string, string> = {
    nyiso: "NYC",
    isone: "Internal hub",
    pjm: "WESTERN HUB",
    caiso: "NP15",
  };
  const place =
    [location, preferred[data.market]].find((v) => locations.includes(v)) ??
    locations[0] ??
    "";
  const zone = linked
    ? place
    : areas.includes(area)
      ? area
      : (areas.find(
          (a) => a === "Rest of system" || a === "RTO" || a === "PJM_RTO",
        ) ??
        areas[0] ??
        "");
  return {
    place,
    zone,
    locations,
    areas,
    linked,
    rows: rows.filter((r) => r.area === zone),
    real: rt.values?.[place],
    ahead: paired ? da.values?.[place] : undefined,
  };
}
export function reserveLabel(market: string, product: string) {
  if (market !== "pjm") return product;
  switch (product) {
    case "SR":
      return "Synchronized";
    case "PR":
      return "Primary";
    case "30MIN":
      return "30 min";
    default:
      return product;
  }
}
export function delayed(report: Report<unknown>, now: number, minutes: number) {
  return report.error || !report.end || now - report.end > minutes * 60000;
}
export function quote(value?: number | null) {
  return value == null || !Number.isFinite(value)
    ? "—"
    : value.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
}
