import type { MultiPolygon, Polygon, FeatureCollection } from "geojson";
type Metric = number | null;
export type Profile = {
  id: number;
  name: string;
  state: string;
  type: string;
  counties: string[];
  markets: string[];
  sales: {
    service: string;
    ba: string;
    customers: Metric;
    mwh: Metric;
    imputed?: boolean;
    rates: Metric[];
  }[];
  programs: {
    kind: string;
    ba: string;
    sectors?: string[];
    incentives?: Metric;
    savings?: Metric;
    bySector?: Metric[];
    enrolled?: Metric;
    peakMW?: Metric;
    solarMW?: Metric;
    basis?: string;
    installations?: number;
  }[];
  reliability: [string, Metric, Metric, Metric, Metric][];
  assets: [
    plant: number,
    name: string,
    state: string,
    unit: string,
    mw: Metric,
    operator: boolean,
    share: Metric,
  ][];
  legacyAreas?: string[];
  archiveName?: string;
  publisher?: string;
  certificates?: number[];
  referencePlace?: [string, number, number];
  circuits?: [Metric, Metric];
  connections?: [number, string, string, string, Metric][];
  charging?: { id: number; topics: Record<string, string[]> };
  territoryFile?: string;
  territory?: Polygon | MultiPolygon;
};
export type Directory = {
  year: number;
  profiles: Record<string, Profile>;
  counties: Record<
    string,
    { state: string; name: string; geometry: Polygon | MultiPolygon }
  >;
};
export const aliases: Record<number, string> = {
  16604: "CPS Energy",
  5078: "CoServ",
  4262: "PenTex",
  14328: "PG&E",
  11292: "Lubbock Power Light",
  40051: "TNMP",
  17698: "SWEPCO",
  4110: "ComEd",
  4226: "Con Edison",
  13511: "NYSEG",
  54913: "Eversource",
  1009: "Austin Utilities",
  13781: "Xcel Energy",
  14354: "PacifiCorp · Rocky Mountain Power / Pacific Power",
  12647: "Minnesota Power",
};
export const sourceMN = "https://mn.gov/puc/activities/maps/";
export const programs: Record<string, string[][]> = {
  "44372-TX": [
    [
      "Energy efficiency incentives",
      "https://www.oncor.com/content/oncorwww/talot/en/home/faq.html",
    ],
    [
      "Delivery tariffs",
      "https://www.oncor.com/us/en/home/about-us/regulatory/tariffs-rate-schedules.html",
    ],
  ],
  "8901-TX": [
    [
      "Electric efficiency programs",
      "https://www.centerpointenergy.com/en-us/SaveEnergyandMoney/Pages/electric-efficiency-programs-we-offer.aspx?au=res&sa=HO",
    ],
    [
      "Houston delivery rates",
      "https://www.centerpointenergy.com/en-us/Services/Pages/Houston-Electric-Residential-Rates.aspx?au=bus&sa=ho",
    ],
  ],
  "1015-TX": [
    [
      "Air conditioning rebates",
      "https://austinenergy.com/energy-efficiency/rebates-incentives/residential/cooling-heating/ac",
    ],
    [
      "Weatherization assistance",
      "https://austinenergy.com/energy-efficiency/rebates-incentives/residential/home-improvements/weatherization-assistance",
    ],
    [
      "Approved rates",
      "https://austinenergy.com/en/rates/approved-rates-schedules",
    ],
  ],
  "25177-MN": [
    ["Dakota Electric rate schedules", "https://www.dakotaelectric.com/rates/"],
  ],
  "16181-MN": [
    [
      "Conserve & Save rebates",
      "https://www.rpu.org/rebates-programs/conserve-save-rebates/residential-rebates/",
    ],
  ],
  "1009-MN": [
    [
      "2026 home energy rebates",
      "https://www.austinutilities.com/assetmanager/downloads/Rebate%20Forms/ResidentialEnergy2026_SinglePage.pdf",
    ],
    [
      "2026 residential rates",
      "https://www.austinutilities.com/assetmanager/downloads/ResidentialRateReport_SinglePage_Web.pdf",
    ],
  ],
  "14328-CA": [
    [
      "Ways to lower your bill",
      "https://www.pge.com/en/save-energy-and-money/ways-to-lower-your-bill.html",
    ],
    [
      "Time-of-use plans",
      "https://www.pge.com/en/account/rate-plans/time-of-use-rate-plans.html",
    ],
  ],
  "4226-NY": [
    [
      "Clean energy programs",
      "https://www.coned.com/en/save-money/explore-clean-energy-programs",
    ],
    [
      "Electric rate FAQs",
      "https://www.coned.com/en/rates-tariffs/rates/electric-rates-schedule/faqs",
    ],
  ],
  "13511-NY": [
    [
      "Residential rebates",
      "https://www.nyseg.com/en/residential-rebates-and-programs",
    ],
  ],
  "54913-MA": [
    ["Home energy assessment", "https://page.eversource.com/assessment?pp=1"],
  ],
  "10000-MO": [
    ["Find an efficiency contractor", "https://findprovider.evergy.com/"],
  ],
  "4110-IL": [
    [
      "2026 efficiency program update",
      "https://www.comed.com/news/news-releases/2026-04-23",
    ],
  ],
};
export function searchUtilities(
  data: Directory,
  query: string,
  state: string,
  market: string,
  county: string,
  /** The open map. Its utilities come first and the rest stay listed. */
  here: { states: string[]; market?: string } = { states: [] },
) {
  const term = query.trim().toLowerCase();
  function rank(p: Profile) {
    if (String(p.id) === term) return 0;
    if ([p.name, aliases[p.id]].some((v) => v?.toLowerCase().startsWith(term)))
      return 1;
    return p.name.toLowerCase().includes(term) ? 2 : 3;
  }
  function distance(p: Profile) {
    if (!here.states.includes(p.state)) return 2;
    return here.market && p.markets.includes(here.market) ? 0 : 1;
  }
  return Object.keys(data.profiles)
    .filter((k) => {
      const p = data.profiles[k];
      return (
        (!state || p.state === state) &&
        (!market || p.markets.includes(market)) &&
        (!county || p.counties.includes(county)) &&
        (!term ||
          [p.name, p.id, aliases[p.id]]
            .join(" ")
            .toLowerCase()
            .includes(term) ||
          p.counties.some((c) =>
            data.counties[c].name.toLowerCase().includes(term),
          ))
      );
    })
    .sort(
      (a, b) =>
        rank(data.profiles[a]) - rank(data.profiles[b]) ||
        distance(data.profiles[a]) - distance(data.profiles[b]) ||
        data.profiles[a].name.localeCompare(data.profiles[b].name),
    );
}
export const archiveSource = {
  name: "ORNL / DOE · HIFLD archive",
  label: "Historical estimate · 2022",
  url: "https://www.arcgis.com/home/item.html?id=597555ce8e4a4892a030784a7c657fdd",
};
const stateNames: Record<string, string> = {
  ak: "Alaska",
  al: "Alabama",
  ar: "Arkansas",
  az: "Arizona",
  ca: "California",
  co: "Colorado",
  ct: "Connecticut",
  dc: "District of Columbia",
  de: "Delaware",
  fl: "Florida",
  ga: "Georgia",
  hi: "Hawaii",
  ia: "Iowa",
  id: "Idaho",
  il: "Illinois",
  in: "Indiana",
  ks: "Kansas",
  ky: "Kentucky",
  la: "Louisiana",
  ma: "Massachusetts",
  md: "Maryland",
  me: "Maine",
  mi: "Michigan",
  mn: "Minnesota",
  mo: "Missouri",
  ms: "Mississippi",
  mt: "Montana",
  nc: "North Carolina",
  nd: "North Dakota",
  ne: "Nebraska",
  nh: "New Hampshire",
  nj: "New Jersey",
  nm: "New Mexico",
  nv: "Nevada",
  ny: "New York",
  oh: "Ohio",
  ok: "Oklahoma",
  or: "Oregon",
  pa: "Pennsylvania",
  ri: "Rhode Island",
  sc: "South Carolina",
  sd: "South Dakota",
  tn: "Tennessee",
  tx: "Texas",
  ut: "Utah",
  va: "Virginia",
  vt: "Vermont",
  wa: "Washington",
  wi: "Wisconsin",
  wv: "West Virginia",
  wy: "Wyoming",
};
export const areaSources: Record<
  string,
  { state: string; name: string; label: string; url: string }
> = {
  ...Object.fromEntries(
    Object.entries(stateNames).map(([k, state]) => [
      k,
      { state, ...archiveSource },
    ]),
  ),
  mn: {
    state: "Minnesota",
    name: "Minnesota Commerce",
    label: "MN · January 2026",
    url: "https://www.arcgis.com/home/item.html?id=f1b545bcc02f42fcb9b9eada85c32494",
  },
  ia: {
    state: "Iowa",
    name: "Iowa Utilities Board · CC BY",
    label: "IA · Electric service areas",
    url: "https://www.arcgis.com/home/item.html?id=8352a5af1f854f0ab6138e2c6d26b2f3",
  },
  in: {
    state: "Indiana",
    name: "Indiana Utility Regulatory Commission",
    label: "IN · Reference only",
    url: "https://www.arcgis.com/home/item.html?id=9573d22f7d544b6d82e4c4c483868d52",
  },
  ky: {
    state: "Kentucky",
    name: "Kentucky Public Service Commission · CC0",
    label: "KY · Electric service areas",
    url: "https://www.arcgis.com/home/item.html?id=4b3dabc379344a39bd4a4c320a00c506",
  },
  mi: {
    state: "Michigan",
    name: "State of Michigan",
    label: "MI · Electric service areas",
    url: "https://www.arcgis.com/home/item.html?id=0e5d879b789d496f96d7dba37259b9bd",
  },
  ut: {
    state: "Utah",
    name: "UGRC, UDPU, Rocky Mountain Power, Murray City, City of Hurricane, Heber Light and Power · CC BY 4.0",
    label: "UT · Electric service areas",
    url: "https://www.arcgis.com/home/item.html?id=92916071272248d48dcd546dd2ec72ec",
  },
  vt: {
    state: "Vermont",
    name: "Vermont Department of Public Service",
    label: "VT · Generalized franchises",
    url: "https://www.arcgis.com/home/item.html?id=3c32cb858027401a8505fc4b04848544",
  },
  tx: {
    state: "Texas",
    name: "City of Austin",
    label: "City service area · Dec 2023",
    url: "https://datahub.austintexas.gov/Locations-and-Maps/UTILITIESCOMMUNICATION_austin_energy_service_area/w5fd-ctq4",
  },
};
export const areaStates = Object.keys(areaSources).sort((a, b) =>
  areaSources[a].state.localeCompare(areaSources[b].state),
);
export function areaMode(value: string | null) {
  return value === "us" || (value && Object.hasOwn(areaSources, value))
    ? value
    : "";
}
export function hasArea(p: Profile, mode: string) {
  return (
    !!(p.territory || p.territoryFile) &&
    (mode === "us" || mode === p.state.toLowerCase())
  );
}
export type Shapes = Record<string, Polygon | MultiPolygon>;
export function checkAreas(
  data: Directory,
  state: string,
  doc: { state: string; areas: Shapes },
) {
  const keys = Object.keys(data.profiles).filter((k) =>
    hasArea(data.profiles[k], state),
  );
  if (
    !keys.length ||
    doc.state !== state.toUpperCase() ||
    Object.keys(doc.areas).length !== keys.length ||
    keys.some(
      (k) =>
        !["Polygon", "MultiPolygon"].includes(doc.areas[k]?.type) ||
        !doc.areas[k].coordinates?.length,
    )
  )
    throw Error("Incomplete service areas");
  return doc.areas;
}

export function publishedAreas(
  keys: string[],
  shapes: Shapes,
): FeatureCollection<Polygon | MultiPolygon> {
  return {
    type: "FeatureCollection",
    features: keys
      .filter((k) => Object.hasOwn(shapes, k))
      .map((k) => ({
        type: "Feature",
        properties: { id: k, territory: true, color: parseInt(k, 10) % 5 },
        geometry: shapes[k],
      })),
  };
}
export function reportingAreas(
  data: Directory,
  keys: string[],
  selected: string,
): FeatureCollection<Polygon | MultiPolygon> {
  const p = data.profiles[selected];
  if (p?.territory)
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { count: 1, territory: true },
          geometry: p.territory,
        },
      ],
    };
  const counts = new Map<string, number>();
  for (const key of p ? [selected] : keys)
    for (const id of data.profiles[key].counties)
      counts.set(id, (counts.get(id) ?? 0) + 1);
  return {
    type: "FeatureCollection",
    features: Array.from(counts, ([id, count]) => ({
      type: "Feature",
      properties: { id, count },
      geometry: data.counties[id].geometry,
    })),
  };
}

type AreaSource = Pick<typeof archiveSource, "name" | "url" | "label">;
const publishers: Record<string, AreaSource> = {
  ak1: {
    name: "Regulatory Commission of Alaska · DCCED",
    label: "AK · Certificate area",
    url: "https://maps.commerce.alaska.gov/server/rest/services/Services/CDO_Utilities/MapServer/90",
  },
  al: {
    name: "Alabama Power",
    label: "AL · Distribution territory",
    url: "https://www.arcgis.com/home/item.html?id=c3b82f947d0247fcb22313f432d58c57",
  },
  ar: {
    name: "Arkansas Geographic Information Office",
    label: "AR · Service area reference",
    url: "https://gis.arkansas.gov/arcgis/rest/services/FEATURESERVICES/Utilities/FeatureServer/12",
  },
  az: {
    name: "Maricopa County GIS · AZCC providers",
    label: "AZ · Jurisdictional providers",
    url: "https://www.arcgis.com/home/item.html?id=5f5df33815d64c10a5a8e87cd5fe91c6",
  },
  ca: {
    name: "California Energy Commission · IOU & POU",
    label: "CA · Approximate planning area",
    url: "https://www.arcgis.com/home/item.html?id=30410214d637434ba1003cbdcc32cf55",
  },
  ca1: {
    name: "California Energy Commission · Other",
    label: "CA · Approximate planning area",
    url: "https://www.arcgis.com/home/item.html?id=07224640a2fe42f89399be796e7b8810",
  },
  fl: {
    name: "Orlando Utilities Commission",
    label: "FL · Orlando electric area only",
    url: "https://www.arcgis.com/home/item.html?id=eff19c07db894db8800e61a3e9b29b53",
  },
  ga: {
    name: "Blue Ridge Mountain EMC",
    label: "GA & NC · Service area",
    url: "https://www.arcgis.com/home/item.html?id=419cf664610b4a21b7a15f6bb69b86aa",
  },
  id1: {
    name: "State of Idaho · Provider GIS files",
    label: "ID · Geographic reference",
    url: "https://www.arcgis.com/home/item.html?id=88b876b91ca14dc6b94d7794522c7373",
  },
  ks1: {
    name: "Kansas Corporation Commission · DASC",
    label: "KS · Certified areas · 2025",
    url: "https://www.arcgis.com/home/item.html?id=ae6d07b64df14fd3874d8823afbcfde2",
  },
  ma1: {
    name: "MassGIS · Massachusetts DPU",
    label: "MA · Town reference · Oct 2025",
    url: "https://www.arcgis.com/home/item.html?id=1710ebf6cf614b5fa97c0a269cece375",
  },
  me: {
    name: "Maine PUC",
    label: "ME · Reference map · 2020",
    url: "https://www.arcgis.com/home/item.html?id=03cb7df975ef488f8a248ef55e6c6470",
  },
  ms1: {
    name: "Mississippi Public Utilities Staff · CAMIS / MARIS",
    label: "MS · Certificated areas",
    url: "https://www.arcgis.com/home/item.html?id=5a08ea9c3f6140479260f1f15e115bd1",
  },
  nm: {
    name: "NM DoIT · Rural Electric Cooperative Association",
    label: "NM · Cooperative reference",
    url: "https://www.arcgis.com/home/item.html?id=0220614f61d64382af9aa2e7dfa84233",
  },
  oh1: {
    name: "Public Utilities Commission of Ohio · ODOT",
    label: "OH · Service area reference",
    url: "https://tims.dot.state.oh.us/ags/rest/services/Boundaries/PUCO_Electric_Service_Areas/MapServer/0",
  },
  ok: {
    name: "Ozarks Electric Cooperative",
    label: "OK · Distribution territory",
    url: "https://www.arcgis.com/home/item.html?id=335ef3a66ed847b6a91b3f7bef23f80c",
  },
  or: {
    name: "Oregon Department of Energy",
    label: "OR · Overlaps possible",
    url: "https://www.arcgis.com/home/item.html?id=ad388a7d1456473da7d6a3b2baec7039",
  },
  tx1: {
    name: "New Braunfels Utilities",
    label: "TX · Electric service boundary",
    url: "https://maps.nbutexas.com/arcgis/rest/services/AGO/Service_Boundaries/MapServer/2",
  },
  tx2: {
    name: "Bryan Texas Utilities",
    label: "TX · BTU service area",
    url: "https://maps.bryantx.gov/server/rest/services/Service_Territory/BTU_Service_Territory/MapServer/3",
  },
  wa: {
    name: "Washington UTC",
    label: "WA · Display only",
    url: "https://www.arcgis.com/home/item.html?id=ef94dd5f2fa747f3ba3e70ba7413add7",
  },
  wi0: {
    name: "Public Service Commission of Wisconsin",
    label: "WI · Electric service territory",
    url: "https://www.arcgis.com/home/item.html?id=a5015cdc6c03438e839b55473d45fa6f",
  },
};

function sourceKey(p: Profile) {
  return p.publisher === "wi1" || p.publisher === "wi2" ? "wi0" : p.publisher;
}

export function territorySource(p: Profile): AreaSource {
  if (p.archiveName) return archiveSource;
  const key = sourceKey(p);
  return key ? publishers[key] : areaSources[p.state.toLowerCase()];
}

export function sourcesFor(mode: string): AreaSource[] {
  const local: AreaSource[] = (mode === "us" ? areaStates : [mode])
    .map((k) => areaSources[k])
    .filter((source) => source.url !== archiveSource.url);
  return local.concat(
    Object.entries(publishers)
      .filter(
        ([k]) =>
          mode === "us" || k.startsWith(mode) || (mode === "nc" && k === "ga"),
      )
      .map(([, source]) => source),
  );
}

export function inSource(p: Profile, scope: string) {
  if (!scope) return true;
  if (scope === "archive") return !!p.archiveName;
  if (scope === "certificate")
    return !p.archiveName && ["ak1", "ks1", "ms1"].includes(p.publisher ?? "");
  return !p.archiveName;
}

export function areaNote(p: Profile) {
  if (p.certificates?.length)
    return (
      "RCA certificate" +
      (p.certificates.length > 1 ? "s" : "") +
      " · " +
      p.certificates.join(", ")
    );
  if (p.publisher === "ma1")
    return "Town-level reference. Shared towns are omitted.";
  if (p.publisher === "ca" || p.publisher === "ca1")
    return "Planning reference only. Confirm service with the load-serving entity.";
  if (p.publisher === "fl")
    return "Only the Orlando layer is included. St. Cloud is separate.";
  if (p.publisher === "or")
    return "The state combines provider and map sources. Service areas may overlap.";
  return "";
}
