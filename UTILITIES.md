# Electric utilities

Open [Utilities](https://pulsixenergy.ai/grid/map/?region=national&utilities=1) or use **Layers → Utilities** on any regional map. Search by name, EIA number or county. The filters narrow the directory independently of the market demand charts. Click a reporting county to see all the matching providers there. Market declarations are incomplete, especially on the short form. State and utility selections do not establish the supplier for an address.

Select **Rates, incentives & assets** for a shareable profile, for example [Austin Energy](https://pulsixenergy.ai/grid/map/?utility=1015-TX&region=texas). On small screens reopen Layers after the map zooms. Gold rings identify plants associated with the selected utility in the annual inventory. They use a separate layer independent of technology and market filters. A single plant can have several operators or owners at the generator level.

## Texas and national coverage

The December 28, 2026 build adds the following sources to the Lower 48 and DC directory. A profile belongs to one state. An EIA utility ID can appear in several states.

| Evidence | Coverage | How to use it |
| --- | --- | --- |
| Publisher service areas | 595 of 3,026 utility-state profiles across eight states | Select a profile to see its outline. Unmatched profiles show reporting counties. |
| Rate schedules | 27,298 records for 2,410 IDs across 2,580 profiles, including 118 of 150 Texas profiles | Filter by sector and open a schedule for full terms. An ID match can include other states, historical plans and third-party rates. |
| Local residential examples | 18 residential examples and archived schedules | Check the date, service type, adjustments and territory on each card. |
| Incentive terms | 24 profiles with provider or city sources | Confirm enrollment, contractor rules and funding. Annual EIA incentive totals describe program spending. |
| FERC Form 1 | 17,598 line and 35,397 substation rows for 101 matched IDs, six in Texas | Search reported endpoints or station labels. Equipment can repeat within a facility. |
| Ownership filings | 13 substations and four corridors with dated evidence | Open a source for the nature and date of the interest. Eleven stations and five ways on one corridor have map matches. |

### Boundaries

The [City of Austin service area](https://datahub.austintexas.gov/Locations-and-Maps/UTILITIESCOMMUNICATION_austin_energy_service_area/w5fd-ctq4) is a public-domain geographic reference with a December 2023 geometry vintage. The build checks the utility name, shape, coverage of downtown Austin, exclusion of central Georgetown and overlap of at least 95% with reporting counties. Check exceptions with [Austin Energy](https://austinenergy.com/about/company-profile/electric-system/service-area-map). A point inside the service territory can be outside city limits.

All Texas profiles link to the [Texas commission](https://gis.puc.texas.gov/). Its digital viewer is approximate. Consult the commission's scanned county maps and subsequent orders for approved boundaries. This build excludes the statewide layers carrying third-party terms. Profile links let users open additional utility maps directly without sharing a search address.

### Browse service areas

Select **Utilities → Map coverage → All published service areas** or use `?region=national&utilities=1&areas=us`. Replace `us` with a state code below to open a state view. Choose **Reporting counties** to restore the full directory. The profile counts below describe matched utility-state records. They say nothing about the fraction of land, customers or load served.

| State | Profiles with polygons | Source and scope |
| --- | ---: | --- |
| ia | 175 / 182 | [Iowa Utilities Board](https://www.arcgis.com/home/item.html?id=8352a5af1f854f0ab6138e2c6d26b2f3), CC BY. One source row with no geometry (1170) contributes no area. |
| mn | 158 / 170 | [Minnesota Commerce](https://mn.gov/puc/activities/maps/), January 2026. See below. |
| in | 106 / 119 | [Indiana Utility Regulatory Commission](https://www.arcgis.com/home/item.html?id=9573d22f7d544b6d82e4c4c483868d52). Visual guide only. See [Indiana GIS law](https://www.in.gov/gis/indiana-gis-law/) and the [AES Indiana name change](https://www.aesindiana.com/aes-indiana-history). |
| ky | 57 / 59 | [Kentucky Public Service Commission](https://www.arcgis.com/home/item.html?id=4b3dabc379344a39bd4a4c320a00c506), CC0. Verify critical information independently. |
| mi | 52 / 58 | [State of Michigan](https://www.arcgis.com/home/item.html?id=0e5d879b789d496f96d7dba37259b9bd), public record provided as is. |
| ut | 32 / 51 | [UGRC, UDPU, Rocky Mountain Power, Murray City, City of Hurricane, Heber Light and Power](https://www.arcgis.com/home/item.html?id=92916071272248d48dcd546dd2ec72ec), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [PacifiCorp](https://www.pacificorp.com/about.html) uses Rocky Mountain Power in Utah. |
| vt | 14 / 17 | [Vermont Department of Public Service](https://www.arcgis.com/home/item.html?id=3c32cb858027401a8505fc4b04848544). Generalized open geodata. Consult PUC paper maps and legal records for actual boundaries. |
| tx | 1 / 150 | City of Austin only. Other providers retain reporting counties and source links. |

The six additional state files were retrieved on December 28, 2026. This is a retrieval date. Publishers update their records independently. No publisher warrants accuracy or endorses this adaptation. State links include terms, credits and limitations. For an address, verify the provider and eligibility directly.

- `service_areas.py` pins the public queries, hashes and row counts. It groups disconnected parts by trimmed provider name and keys reviewed associations by the lowest publisher object ID in each group. A source change requires rechecking all names and EIA IDs. The build never picks the closest spelling or polygon.
- Validate positive polygon area, unique destinations and at least 95% planar overlap with reporting counties. Twelve city reference points cover the six new states. Unassigned records, uncertain associations and failed county matches remain outside the published view.
- Some sources encode interior rings as nested shells. Repair invalid input with GEOS and compare the result against signed ring area within 0.01% plus a small numerical floor. Combine disconnected pieces. Kentucky detail uses topology-preserving simplification at 0.00007 degrees with a 1% area limit.
- The national preview simplifies each outline at 0.002 degrees with a finer fallback and a 3% area limit. Generalization can introduce small gaps or overlaps between neighbors. Select a utility to load state detail. State files are separate so browsing one state does not download every polygon.
- For a new state, add a reviewed source, attribution, regression points and explicit profile associations. Update `eia.AREA_FILES`, `web/utilityData.ts`, route tests and this coverage table. Confirm the full compressed response fits the hosting limit.

### Minnesota

In **Utilities**, choose **Map coverage → Minnesota** or open the map with `?region=national&utilities=1&areas=mn`. Select a colored polygon to open its utility. Colors distinguish adjacent areas where possible and carry no quantitative meaning. Return to reporting counties to see the full directory.

[Minnesota Commerce published 181 areas on January 6, 2026](https://www.arcgis.com/sharing/rest/content/items/f1b545bcc02f42fcb9b9eada85c32494/info/metadata/metadata.xml?format=default&output=html). The map relates 158 of those features to 158 Minnesota EIA profiles, including the original two pilot areas. The state outlines are geographic references and can change. Review the [state maps](https://mn.gov/puc/activities/maps/) and [MnGeo disclaimer](https://mn.gov/mngeo/gis-data-and-maps/disclaimer.jsp). The state and its agencies do not warrant accuracy, completeness or fitness for a particular use.

- Read the full-resolution service response. Reducing decimal precision before validation damaged small rings in seven features. Both the state source and EIA files are checksum pinned.
- Review `MN_MATCHES` against both publisher names and EIA names whenever either source changes. The table maps a state object ID to exactly one utility ID. Check supplier class, polygon validity, at least 95% planar overlap with reported counties and reference points for Rochester, Austin, Minneapolis and Duluth. [Minnesota utility names](https://www.house.mn.gov/hrd/pubs/ss/ssegutil.pdf#page=2) explain the Northern States Power / Xcel and ALLETE / Minnesota Power matches.
- Leave gaps for joint areas, unmatched identities, partial areas and failed checks. For example, both City of Staples features are held back, and the City of Kandiyohi is separate from the cooperative. A blank area does not imply lack of electricity service.
- The directory indicates a separate state file through `territoryFile`. The browser downloads it only for a relevant map selection. Packaging and the viewer check its profile keys before use. A failed download offers a retry. Keep the state file within the public response limit.
- Iowa profiles without a match retain an external state reference. Wisconsin, New York, Florida, Massachusetts and Oregon offer external state lookups only.

### Rates and incentives

The archive adapts the [OpenEI Utility Rate Database](https://data.openei.org/submissions/5) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The builder selects approved records with a matching EIA ID, effective date through the snapshot date and no listed end date. It extracts first-meter monthly amounts and uniform base energy charges where applicable. A missing end date does not establish current availability. Open the original record for time periods, demand, tiers and adjustments.

The [PUCT reports](https://ftp.puc.texas.gov/public/puct-info/industry/electric/rates/tdr/tdu/) provide December 1, 2026 residential delivery examples for Oncor, CenterPoint, TNMP and AEP Texas Central and North. Keep the published totals where the unit price is rounded. Retail supply costs extra. The [Austin estimate](https://austinenergy.com/rates/residential-rates) uses inside-city residential tiers, a monthly charge and five adjustments. It excludes taxes, special plans, credits and solar. The [CoServ notice](https://www.coserv.com/what-to-expect-on-your-december-2026-bill/) gives a dated per-kWh price. Provider links and program summaries in `web/utilityEvidence.ts` were checked in December 2026. Review these alongside the monthly examples as sources change.

The Minnesota examples use [Xcel’s regular plan](https://mn.my.xcelenergy.com/s/billing-payment/residential-rates/residential-plan), [Connexus residential charges](https://www.connexusenergy.com/residential/billing-and-rates/rates-and-conditions), [Minnesota Power’s residential rate](https://www.mnpower.com/ResidentialRates) and [Otter Tail Rate 101](https://www.otpco.com/pricing/minnesota-pricing/residential-rate-summary-mn/). Each card identifies the specific components shown. Check current adjustments before estimating bills. Utility profiles link to program rules, including Dakota Electric’s solar incentive.

The additional examples include Ames, AES Indiana, Consumers Energy, LG&E, Kentucky Utilities, Rocky Mountain Power and Green Mountain Power. AES is a dated 2024 example. The Ames sustainability grant is municipal and the Utah battery program is for commercial and industrial customers. Use each provider link to check the tariff edition, eligibility, enrollment windows and available funding.

### Infrastructure

Regional asset search checks filed owners, OpenStreetMap owner tags and operators, with separate labels. The 2014 Blackhawk–Hazleton agreement covers joint ownership on the western portion. It does not justify assigning every mapped segment to one party. The Cavendish record comes from a draft plan. Profile-only records have no location link until a map reference can be verified.

The 2025 [FERC Form 1](https://www.ferc.gov/sites/default/files/2020-04/form-1.pdf) inventory uses [Catalyst Cooperative PUDL](https://docs.catalyst.coop/pudl/en/v2026.10.0/data_dictionaries/pudl_db.html). Start with schedule 422 respondents, require unambiguous PUDL and EIA associations and use the latest annual schedule 426 filing for each matched respondent. The explicit Oncor exception requires both XBRL code C001486 and the exact respondent name for EIA 44372. Respondents may report leased and shared assets. Coverage excludes utilities without a matched transmission respondent.

OpenStreetMap operator and owner tags describe separate community reports. Dated filings are linked independently. A map annotation requires the exact way reference, source name, asset type and voltage where specified. A historical corridor reference does not establish title for a particular span. A mismatch suppresses the annotation. Rebuild regional map data with `prepare.py` to include new OSM owner tags.

## Reproduce the snapshot

Run `uv run --locked --group build python utilities.py` from the project root before local exploration or packaging. The build verifies source checksums, keeps raw files in the ignored cache and writes `.cache/utilities.json.gz`. The map fetches this file on demand. The same command writes `.cache/utility-areas-<code>.json.gz` for the national preview and seven state files. Austin stays in the directory. Only profile pages request the two additional snapshots, `.cache/utility-rates.json.gz` and `.cache/utility-wires.json.gz`. Use `--core-only` for local map development to skip both supplemental builds and leave any existing supplements untouched. Hosted packaging requires the full build. Some URLs track the latest release. If a checksum changes, review the new data, terms, date and coverage before updating pins in `utilities.py` or `utility_supplements.py`. A directory failure leaves the rest of the grid available. No private records, utility credentials or address lookups are required.

- [EIA-861](https://www.eia.gov/electricity/data/eia861/) from [PUDL archive 23241340](https://zenodo.org/records/23241340). Use 2025 Service Territory as the membership table and join utility ID plus state. The 2,834 IDs have 3,026 state profiles across the Lower 48 and DC. The 11,713 mapped county associations use [Census cartographic files](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html) from 2024 and 2021 in Connecticut for legacy reporting counties. Preserve independent city suffixes. Omit the duplicate legacy Bedford City entry where the same utility already reports Bedford County. A filled county indicates distribution equipment somewhere in the county.
- Keep bundled sales (A), delivery (C) and short-form totals separate. Preserve each balancing authority and imputation flag where available. Calculate cents per kWh as 100 times revenue in thousands of dollars divided by positive MWh. A delivery figure omits competitive supply charges. Never use these annual averages as quotes. Reliability figures separate event definitions and standards.
- Energy Efficiency and Demand Response show reported customer incentive spending in dollars and annual energy savings. Efficiency figures are incremental for the reporting year. Dynamic Pricing shows reported sectors. Missing schedules do not establish absence. Provider links in `web/utilityData.ts` are manually selected. Verify program year, funding, class and service eligibility with each provider.
- [EIA-860](https://www.eia.gov/electricity/data/eia860/) from [PUDL archive 22710654](https://zenodo.org/records/22710654). Match the operable generator schedule to ownership by plant code and generator ID. Keep reported fractional interests. Attribute 100% to the operator only for sole ownership code S without a listed share. ID-level assets span states and may differ from the newer EIA-860M map. Do not sum repeats across profiles. Distribution and transmission asset owners require separate evidence.

## Contribute

For each new boundary, document publisher, redistribution terms, effective date, matching EIA IDs, exception policy and regression points. Fail closed when the upstream geometry changes. For tariffs and incentives, include the provider URL, eligible sectors, dates and review evidence. Keep restricted data, personal account records and generated assets out of git. The MIT license covers code. Upstream data retains its own terms.
