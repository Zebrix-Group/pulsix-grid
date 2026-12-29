export type Evidence = {
  utility?: string;
  name: string;
  kind: "Line" | "Substation";
  owner: string;
  reference: string;
  source: string;
  refs: string[];
  mapping?: string;
  voltage?: number;
};
export const serviceMaps: Record<string, [string, string]> = {
  "44372-TX": [
    "Oncor territory lookup",
    "https://www.oncor.com/us/en/home/oncor-service-territory-page.html",
  ],
  "1892-TX": [
    "Bluebonnet service area map",
    "https://www.bluebonnet.coop/service-area-map",
  ],
  "5078-TX": [
    "CoServ service lookup",
    "https://www.coserv.com/service/residential/set-up-residential-services/",
  ],
  "40051-TX": ["TNMP service areas", "https://tnmp.com/about-us/service-areas"],
  "7129-TX": [
    "City of Georgetown service area map",
    "https://gisstaticwebfiles.blob.core.windows.net/gis/pdfs/Scripted/ElectricServiceAreas_Letter.pdf",
  ],
  "1015-TX": [
    "Austin Energy service area map",
    "https://austinenergy.com/about/company-profile/electric-system/service-area-map",
  ],
};
const docket = "https://interchange.puc.texas.gov/Documents/";
const filings = docket + "52933_31_1233203.PDF#page=4";
export const evidence: Evidence[] = [
  {
    name: "Gilleland Creek",
    utility: "1015-TX",
    kind: "Substation",
    owner: "Austin Energy and Lower Colorado River Authority (joint)",
    reference: "Austin council backup · 2017",
    source:
      "https://services.austintexas.gov/edims/document.cfm?id=287080#page=2",
    refs: ["way/156262426"],
    mapping: "Gilleland Creek Substation",
  },
  {
    name: "Roanoke",
    utility: "44372-TX",
    kind: "Substation",
    owner: "Oncor",
    reference: "PUCT 55067 · 2023",
    source: docket + "55067_2_1301909.PDF#page=14",
    refs: ["way/171478878"],
    mapping: "Roanoke Substation",
    voltage: 345,
  },
  {
    name: "Sand Lake",
    utility: "44372-TX",
    kind: "Substation",
    owner: "Oncor",
    reference: "PUCT 52933 · 2022",
    source: filings,
    refs: ["way/1006103059"],
    mapping: "Sand Lake Switching Station",
    voltage: 345,
  },
  {
    name: "Bearkat",
    kind: "Substation",
    owner: "Wind Energy Transmission Texas",
    reference: "PUCT 52933 · 2022",
    source: filings,
    refs: ["way/453310293"],
    mapping: "Bearkat Substation",
    voltage: 345,
  },
  {
    name: "North McCamey",
    kind: "Substation",
    owner: "LCRA Transmission Services Corporation",
    reference: "PUCT 52933 · 2022",
    source: filings,
    refs: ["way/343434430"],
    mapping: "North McCamey Subsation",
    voltage: 345,
  },
  {
    name: "Tradinghouse – Venus",
    utility: "44372-TX",
    kind: "Line",
    owner: "Oncor",
    reference: "PUCT order 38230 · finding 151",
    source: docket + "38230_1658_683596.PDF#page=23",
    refs: [
      "way/172111112",
      "way/1462376317",
      "way/1462839671",
      "way/1462839672",
      "way/1462839673",
    ],
    mapping: "Tradinghouse - Venus 345kV",
    voltage: 345,
  },
  ...["Cedar Hills", "Desoto"].map((end) => ({
    name: "Watermill – " + end,
    utility: "44372-TX",
    kind: "Line" as const,
    owner: "Oncor",
    reference: "PUCT 52933 · 2022",
    source: docket + "52933_23_1219621.PDF#page=4",
    refs: [],
    voltage: 345,
  })),
];
export function filedOwner(
  layer: string,
  ref: string,
  name: string,
  kv: number,
) {
  return evidence.find(
    (e) =>
      e.refs.includes(ref) &&
      e.mapping === name &&
      (!e.voltage || e.voltage === Number(kv)) &&
      (e.kind === "Line" ? "lines" : "stations") === layer,
  );
}
type Quote = {
  report: string;
  customer: number;
  meter: number;
  energy: string;
  bills: number[];
};
export const delivery: Record<string, Quote> = {
  "44372-TX": {
    report: "Oncor",
    customer: 1.48,
    meter: 2.58,
    energy: "6.9700",
    bills: [38.91, 73.76, 143.46],
  },
  "8901-TX": {
    report: "CenterPoint",
    customer: 2.11,
    meter: 2.79,
    energy: "6.5611",
    bills: [37.71, 70.51, 136.12],
  },
  "40051-TX": {
    report: "TNMP",
    customer: 1.7,
    meter: 5.86,
    energy: "9.3400",
    bills: [54.26, 100.96, 194.36],
  },
  "3278-TX": {
    report: "AEP",
    customer: 1.27,
    meter: 1.97,
    energy: "5.7",
    bills: [31.69, 60.15, 117.05],
  },
  "20404-TX": {
    report: "AEP",
    customer: 1.27,
    meter: 1.97,
    energy: "5.6",
    bills: [31.12, 59, 114.76],
  },
};
export const tiers = [
  [300, 4.872],
  [900, 5.395],
  [2000, 7.901],
  [Infinity, 11.428],
];
export const riders = [
  ["Supply adjustment", 3.912],
  ["Customer assistance", 0.415],
  ["Street lighting", 0.272],
  ["Energy efficiency", 0.41],
  ["Regulatory", 1.799],
] as const;
export function austinEstimate(kwh: number) {
  if (!Number.isFinite(kwh) || kwh < 0) throw Error("Enter non-negative usage");
  let cents = 1735,
    previous = 0;
  for (const [end, rate] of tiers) {
    cents += Math.max(0, Math.min(end, kwh) - previous) * rate;
    previous = end;
  }
  return (
    Math.round(cents + riders.reduce((sum, [, r]) => sum + r * kwh, 0)) / 100
  );
}
const aep = [
  "Residential standard offer",
  "Contractors earn incentives for qualifying upgrades such as a complete high-efficiency AC or heat pump replacement. Ask for an adjusted installation quote.",
  "https://aeptxsaves.com/residential-programs/residential-standard-offer/",
];
export const offers: Record<string, string[][]> = {
  "1015-TX": [
    [
      "AC and heat pump rebates",
      "Qualifying central split and mini-split AC systems can earn $600–$800. Heat pumps can earn $650–$950. A participating contractor and qualifying efficiency ratings are required.",
      "https://austinenergy.com/energy-efficiency/rebates-incentives/residential/cooling-heating/ac",
    ],
  ],
  "8901-TX": [
    [
      "Residential efficiency",
      "Ask a participating contractor about HVAC invoice credits. Amounts depend on system size and efficiency.",
      "https://www.centerpointenergy.com/en-us/residential/save-energy-money/electric-efficiency-programs/residential-electric-efficiency?sa=ho",
    ],
  ],
  "40051-TX": [
    [
      "Home efficiency",
      "Residential and hard-to-reach incentives are delivered through program sponsors. Check eligible improvements before contracting.",
      "https://tnmp.com/energy-efficiency/residential/existing-homes",
    ],
  ],
  "3278-TX": [aep],
  "20404-TX": [aep],
  "16604-TX": [
    [
      "HVAC rebates",
      "Check equipment requirements and use a Texas-licensed HVAC installer.",
      "https://resi-savenow.cpsenergy.com/cps-energy/en/savings/hvac-rebates-specifications/",
    ],
    [
      "Casa Verde",
      "Income-qualified households can apply for weatherization assistance.",
      "https://www.cpsenergy.com/casaverde",
    ],
  ],

  "44372-TX": [
    [
      "Home Energy Efficiency",
      "Homes with Oncor delivery can qualify for insulation and HVAC improvements. Approved providers receive the incentive. Renters need owner permission.",
      "https://www.oncor.com/content/oncorwww/talot/en/home/get-started/residential/home-efficiency.html",
    ],
  ],
  "5078-TX": [
    [
      "PeakTime Perks",
      "Enroll an eligible smart thermostat for a $10 bill credit per participating month, June through September.",
      "https://www.coserv.com/energy-solutions/peaktime-perks/ptp-thermostats/",
    ],
  ],
  "5063-TX": [
    [
      "GreenSense · 2026–27",
      "Denton Municipal Electric customers can apply for eligible efficiency projects. Check measure requirements and separate application rules.",
      "https://www.cityofdenton.com/DocumentCenter/View/10308/GreenSense-Incentive-Program-Manual-2026-2027",
    ],
  ],
  "17698-TX": [
    [
      "HVAC incentives",
      "Texas customers can qualify for up to $3,500 per eligible unit. Review equipment and contractor requirements.",
      "https://www.swepco.com/savings/home/money/incentives/hvac",
    ],
  ],
  "5701-TX": [
    [
      "Residential Solutions",
      "Texas households can check qualifying home upgrades and enhanced incentive criteria.",
      "https://www.epelectric.com/energy-efficiency/texas-residential-energy-efficiency-programs/texas-residential-energy-rebates-and-incentives",
    ],
  ],
};
