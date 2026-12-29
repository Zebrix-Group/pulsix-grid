export type Evidence = {
  utility?: string;
  region?: "miso" | "texas" | "isone";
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
    name: "Blackhawk – Hazleton · western 12 miles",
    utility: "12341-IA",
    kind: "Line",
    owner:
      "MidAmerican Energy and Cedar Falls municipal utility (joint project agreement)",
    reference: "2014 ownership agreement",
    source:
      "https://pucstage.sd.gov/commission/dockets/electric/2014/informational/2014infoel24.pdf#page=7",
    refs: [],
    region: "miso",
  },
  {
    name: "Hazleton",
    kind: "Substation",
    owner: "ITC Midwest",
    reference: "2014 ownership agreement",
    source:
      "https://pucstage.sd.gov/commission/dockets/electric/2014/informational/2014infoel24.pdf#page=7",
    refs: ["way/104480315"],
    mapping: "Hazleton Substation",
    voltage: 345,
    region: "miso",
  },
  {
    name: "Cayuga",
    utility: "15470-IN",
    kind: "Substation",
    owner: "Duke Energy Indiana",
    reference: "Indiana case 46193 · 2025",
    source:
      "https://iurc.portal.in.gov/_entity/sharepointdocumentlocation/9000b9c1-1f93-f011-b4cc-001dd80846ac/bb9c6bba-fd52-45ad-8e64-a444aef13c39?file=46193+Public+Exhibit+No.+6.pdf#page=16",
    refs: [],
    region: "miso",
  },
  {
    name: "Cavendish hydro plant",
    utility: "7601-VT",
    kind: "Substation",
    owner: "Green Mountain Power",
    reference: "Cavendish draft town plan · 2024",
    source:
      "https://outside.vermont.gov/agency/ACCD/bylaws/Bylaws%20and%20Plans%20Approved/Cavendish_proposed_TownPlanAmendments_February_2024.pdf#page=3",
    refs: [],
    region: "isone",
  },
  {
    name: "West Rutland",
    kind: "Substation",
    owner: "Vermont Electric Power Company",
    reference: "West Rutland town plan · 2024",
    source:
      "https://outside.vermont.gov/agency/ACCD/bylaws/Bylaws%20and%20Plans%20Approved/WestRutland_Adopted_TownPlan_March_2024.pdf#page=42",
    refs: ["way/138917420"],
    mapping: "West Rutland Substation",
    voltage: 345,
    region: "isone",
  },
  {
    name: "Wilmarth",
    utility: "13781-MN",
    region: "miso",
    kind: "Substation",
    owner: "Xcel Energy",
    reference: "MN 65-2500-40099 · 2025",
    source:
      "https://mn.gov/cah/assets/65-2500-40099-itm-application-of-xcel-energy-for-route-permit-for-the-mankato-to-mississippi-river-345-kv-transmission-line_tcm19-711865.pdf#page=24",
    refs: ["way/107336795"],
    mapping: "Wilmarth Substation",
    voltage: 345,
  },
  {
    name: "Quarry",
    utility: "13781-MN",
    region: "miso",
    kind: "Substation",
    owner: "Xcel Energy",
    reference: "Big Stone South application · 2023",
    source:
      "https://puc.eip.mn.gov/sites/default/files/2025-05/CN%20app%209.29.23.pdf#page=35",
    refs: ["relation/9094967"],
    mapping: "Quarry Substation",
    voltage: 345,
  },
  {
    name: "Wilton",
    utility: "14232-MN",
    region: "miso",
    kind: "Substation",
    owner: "Otter Tail Power and Minnkota Power (joint)",
    reference: "Minnesota transmission report · 2009",
    source: "https://www.lrl.mn.gov/docs/2009/mandated/091049.pdf#page=55",
    refs: ["way/158134365"],
    mapping: "Wilton Substation",
    voltage: 230,
  },
  {
    name: "Big Stone South",
    utility: "14232-SD",
    region: "miso",
    kind: "Substation",
    owner: "Otter Tail Power",
    reference: "Big Stone South application · 2023",
    source:
      "https://puc.eip.mn.gov/sites/default/files/2025-05/CN%20app%209.29.23%20%281%29.pdf#page=36",
    refs: ["way/641025665"],
    mapping: "Big Stone South Substation",
    voltage: 345,
  },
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
export const stateMaps: Record<string, [string, string]> = {
  IA: [
    "Iowa Utilities Commission · service boundaries",
    "https://iuc.iowa.gov/regulated-industries/electric/electric-service-area-boundary-map",
  ],
  WI: [
    "Wisconsin PSC · interactive service maps",
    "https://psc.wi.gov/Pages/ForConsumers/Maps.aspx",
  ],
  MN: ["Minnesota PUC · service maps", "https://mn.gov/puc/activities/maps/"],
  MA: [
    "Massachusetts DPU · find a provider",
    "https://www.mass.gov/info-details/find-my-electric-gas-and-water-company",
  ],
  NY: [
    "New York DPS · electricity territory map",
    "https://data.ny.gov/Energy-Environment/NYS-Electric-Utility-Service-Territories/q5m9-rahr/about",
  ],
  FL: [
    "Florida PSC · service lookup",
    "https://www.floridapsc.com/find-utility-service",
  ],
  OR: [
    "Oregon PUC · regulated electric companies only",
    "https://www.oregon.gov/puc/utilities/Documents/MAP-Electric-Company.pdf",
  ],
};
export const rateNotes: Record<string, [string, string, string]> = {
  "554-IA": [
    "Ames · standard residential",
    "Monthly service is $14.82. Energy costs 9.29¢/kWh in winter and 11.46¢ in summer before adjustments.",
    "https://www.cityofames.org/My-Government/Departments/Electric-Department/Electric-Rates",
  ],
  "9273-IN": [
    "AES Indiana · May 2024 archive",
    "Historical Rate RS lists $12.50 a month through 325 kWh and $17 above that usage, plus tiered energy charges. Check the latest tariff before budgeting.",
    "https://www.aesindiana.com/sites/aesvault.com/files/2024-05/Residential%20Rates_Effective%2005-09-24.pdf#page=1",
  ],
  "11249-KY": [
    "LG&E · residential time of day",
    "The time-of-day energy option lists 9.177¢/kWh off peak and 19.172¢ on peak. Daily service costs extra.",
    "https://lge-ku.com/residential/billing/time-of-day-rates",
  ],
  "10171-KY": [
    "Kentucky Utilities · residential time of day",
    "The time-of-day energy option lists 7.614¢/kWh off peak and 23.870¢ on peak. Daily service costs extra.",
    "https://lge-ku.com/residential/billing/time-of-day-rates",
  ],
  "4254-MI": [
    "Consumers Energy · summer rate",
    "The posted summer peak is 24.5¢/kWh on weekdays from 2 to 7 p.m., June through September. Check other hours and plan eligibility with the utility.",
    "https://www.consumersenergy.com/residential/account-and-billing/rates/summer-rate",
  ],
  "14354-UT": [
    "Rocky Mountain Power · Schedule 1",
    "September 25, 2026 base rates for a single-phase, single-family home. Monthly service is $12. The first 400 kWh and remaining kWh cost 9.8332¢ and 12.5263¢ each in June–September, or 8.7020¢ and 11.0852¢ in October–May. Riders are additional.",
    "https://www.rockymountainpower.net/content/dam/pcorp/documents/en/rockymountainpower/rates-regulation/utah/Utah_Price_Summary.pdf#page=1",
  ],
  "7601-VT": [
    "Green Mountain Power · Rate 1",
    "Effective October 1, 2026. Standard residential service is $0.66 a day plus 22.639¢/kWh. Usage limits apply.",
    "https://static.greenmountainpower.com/tariffs/rates/Rate-1-Residential.pdf#page=1",
  ],
  "13781-MN": [
    "Xcel Energy · regular residential",
    "The utility summary lists a $6 monthly basic charge and rounded energy prices of 13¢/kWh June–September and 11¢ October–May. Electric space heating has separate winter terms.",
    "https://mn.my.xcelenergy.com/s/billing-payment/residential-rates/residential-plan",
  ],
  "12647-MN": [
    "Minnesota Power · residential",
    "The flat energy charge effective January 1, 2026 is 10.772¢/kWh. Income-qualified customers may receive a discount.",
    "https://www.mnpower.com/ResidentialRates",
  ],
  "689-MN": [
    "Connexus · residential",
    "Monthly service is $16.50 plus 13.90¢/kWh June–September and 12.90¢ October–May before the power cost adjustment.",
    "https://www.connexusenergy.com/residential/billing-and-rates/rates-and-conditions",
  ],
  "14232-MN": [
    "Otter Tail · Rate 101",
    "The standard residential customer charge is $10.75 monthly. Energy charges apply separately. Meter opt-out customers have a different schedule.",
    "https://www.otpco.com/pricing/minnesota-pricing/residential-rate-summary-mn/",
  ],
};
const aep = [
  "Residential standard offer",
  "Contractors earn incentives for qualifying upgrades such as a complete high-efficiency AC or heat pump replacement. Ask for an adjusted installation quote.",
  "https://aeptxsaves.com/residential-programs/residential-standard-offer/",
];
const hawaiiOffers = [
  [
    "Hawaii Energy · home rebates",
    "Residential electric customers on Oahu, Maui, Hawaii Island, Lanai and Molokai can check appliance, cooling and efficiency rebates. Kauai is outside this program.",
    "https://hawaiienergy.com/for-homes/rebates/",
  ],
];
export const offers: Record<string, string[][]> = {
  "8287-HI": hawaiiOffers,
  "19547-HI": hawaiiOffers,
  "11843-HI": hawaiiOffers,
  "12825-MT": [
    [
      "NorthWestern Energy · Efficiency Plus",
      "Montana residential customers can check which efficiency upgrades qualify for electric or gas rebates before purchasing equipment.",
      "https://rates.northwesternenergy.com/billing-payment/ways-to-save/rebates-incentives",
    ],
  ],
  "13214-RI": [
    [
      "Rhode Island Energy · heat pump rebates",
      "Check qualifying air-source systems and contractor requirements. Existing electric baseboard heat can qualify for enhanced incentives.",
      "https://www.rienergy.com/site/ways-to-save/save-money-with-rebates-and-incentives/electric-heating-and-cooling",
    ],
  ],
  "554-IA": [
    [
      "City residential sustainability grants",
      "Ames homeowners can check city funding of up to $4,000 for qualifying solar or whole-home heat pump installations. Confirm the application window and remaining funds.",
      "https://www.cityofames.org/Resident-Services/Sustainability/Grants",
    ],
  ],
  "12341-IA": [
    [
      "SummerSaver",
      "Eligible homes can earn up to $40 per year for letting MidAmerican adjust cooling during peak demand from June through September.",
      "https://www.midamericanenergy.com/summersaver",
    ],
  ],
  "9273-IN": [
    [
      "Smart thermostat rebate",
      "Check qualifying thermostat models and proof-of-purchase requirements for a $50 rebate.",
      "https://www.aesindiana.com/smart-thermostat-rebates",
    ],
  ],
  "10171-KY": [
    [
      "Residential equipment rebates",
      "Eligible electric customers can check incentives for heat pumps, central cooling and heat pump water heaters. Review installation and equipment rules before purchasing.",
      "https://lge-ku.com/residential-rebates",
    ],
  ],
  "11249-KY": [
    [
      "Residential equipment rebates",
      "Eligible electric customers can check incentives for heat pumps, central cooling and heat pump water heaters. Review installation and equipment rules before purchasing.",
      "https://lge-ku.com/residential-rebates",
    ],
  ],
  "4254-MI": [
    [
      "Appliance rebates",
      "Check eligible ENERGY STAR appliances, fuel requirements and the purchase window before applying.",
      "https://www.consumersenergy.com/residential/savings-and-clean-energy/rebates/appliance-rebates",
    ],
  ],
  "14354-UT": [
    [
      "Wattsmart Batteries · commercial and industrial",
      "Eligible customer-generation or net-billing accounts can receive an incentive for allowing battery dispatch. Meter, connectivity and equipment rules apply.",
      "https://www.rockymountainpower.net/content/dam/pcorp/documents/en/rockymountainpower/savings-energy-choices/wattsmart-batteries/RMP_BatteryStorageProgram_Commercial.pdf#page=2",
    ],
  ],
  "7601-VT": [
    [
      "Ductless heat pump rebate",
      "Customers at or below 80% of the area median income may qualify for $2,000 per condenser. Confirm household income and equipment requirements.",
      "https://greenmountainpower.com/rebates-programs/home-and-yard/heat-pump/",
    ],
  ],
  "13781-MN": [
    [
      "Saver’s Switch",
      "Participating households allow cycling of central air during peak events in exchange for summer bill credits from June through September.",
      "https://mn.my.xcelenergy.com/s/residential/heating-cooling/savers-switch",
    ],
  ],
  "12647-MN": [
    [
      "Heat pump rebates · 2026",
      "Through December 31, 2026, eligible air-source units qualify for $400 or $1,000 for cold-climate models. Use a participating contractor.",
      "https://www.mnpower.com/ProgramsRebates/ASHPRebates",
    ],
  ],
  "25177-MN": [
    [
      "Energy Wise solar rebate",
      "Eligible residential accounts can apply for $500 once per property after installation and commissioning. Funding is limited.",
      "https://www.dakotaelectric.com/member-services/programs-rebates/for-your-home/energy-wise-rebates/",
    ],
  ],
  "689-MN": [
    [
      "Heating and cooling rebates",
      "Check eligibility for central and ductless air-source heat pumps before choosing equipment or a contractor.",
      "https://www.connexusenergy.com/residential/save-money-and-energy/rebates-and-programs/heating-and-cooling",
    ],
  ],
  "14232-MN": [
    [
      "Heat pump incentives",
      "Compare per-ton rebates by equipment type, efficiency, contractor and energy control enrollment.",
      "https://www.otpco.com/rebates-and-efficiency-programs/programs/heat-pump/",
    ],
  ],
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

// The filing and the community owner tag have separate provenance.
const byRef = new Map(
  evidence.flatMap((e) => e.refs.map((ref) => [ref, e] as const)),
);
export function ownershipMatch(
  layer: string,
  p: Record<string, any>,
  key: string,
) {
  if (layer !== "stations" && layer !== "lines") return "";
  if (byRef.has(p.ref)) {
    const filing = filedOwner(layer, p.ref, p.name, p.kv);
    if (filing?.owner.toLowerCase().includes(key))
      return "Filing · " + filing.owner;
  }
  if (p.owner?.toLowerCase().includes(key)) return "OSM owner · " + p.owner;
  if (p.operator?.toLowerCase().includes(key))
    return "Operator · " + p.operator;
  return "";
}
