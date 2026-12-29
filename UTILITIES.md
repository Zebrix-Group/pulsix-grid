# Electric utilities

Open [Utilities](https://pulsixenergy.ai/grid/map/?region=national&utilities=1) or use **Layers → Utilities** on any regional map. Search by name, EIA number or county. The filters narrow the directory independently of the market demand charts. Click a reporting county to see all the matching providers there. Market declarations are incomplete, especially on the short form. State and utility selections do not establish the supplier for an address.

Select **Rates, incentives & assets** for a shareable profile, for example [Austin Energy](https://pulsixenergy.ai/grid/map/?utility=1015-TX&region=texas). On small screens reopen Layers after the map zooms. Gold rings identify plants associated with the selected utility in the annual inventory. They use a separate layer independent of technology and market filters. A single plant can have several operators or owners at the generator level.

On the [globe](README.md#see-the-grid-in-3d) each utility gets a column at the middle of its reporting counties. When **Map coverage** shows service areas, it stands at the middle of its area instead. Alaska and Hawaii are included. Search or filter to narrow them. A utility that did not report the chosen measure has no column.

| Column height      | 2025 report                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Electricity        | Bundled, delivery and short-form MWh. A delivery company and the retailers it serves can report the same electricity, so do not add columns together.   |
| Customers          | Customer counts from the same rows, with the same overlap.                                                                                              |
| Home price         | Residential revenue divided by kWh for utilities that sell both power and delivery. This is an average, not a rate offer.                               |
| Time without power | Average interruption time per customer (SAIDI), all events. Utilities use the IEEE or another standard, so compare with care. Columns stop at 31 hours. |
| Customer solar     | Net-metered solar capacity.                                                                                                                             |

## National coverage

The December 28, 2026 build adds the following sources to the 50-state and DC directory. A profile belongs to one state. An EIA utility ID can appear in several states.

| Evidence                   | Coverage                                                                                        | How to use it                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Publisher service areas    | 2,898 of 3,096 profiles, including 595 state or city outlines and 2,303 archival estimates      | Select a profile to see its outline. Unmatched profiles show reporting counties or Census community points.                        |
| Rate schedules             | 27,709 records for 2,469 IDs across 2,639 profiles, including 118 of 150 Texas profiles         | Filter by sector and open a schedule for full terms. An ID match can include other states, historical plans and third-party rates. |
| Local residential examples | 18 residential examples and archived schedules                                                  | Check the date, service type, adjustments and territory on each card.                                                              |
| Incentive terms            | 29 profiles with specific program summaries and 207 with DOE charging topics, with some overlap | Confirm enrollment, contractor rules and funding. Annual EIA incentive totals describe program spending.                           |
| FERC Form 1                | 17,672 line and 35,494 substation rows for 103 matched IDs, six in Texas                        | Search reported endpoints or station labels. Equipment can repeat within a facility.                                               |
| Ownership filings          | 13 substations and four corridors with dated evidence                                           | Open a source for the nature and date of the interest. Eleven stations and five ways on one corridor have map matches.             |

### Federal reference layer

The [national map](https://pulsixenergy.ai/grid/map/?region=national&utilities=1&areas=us) includes Alaska, Hawaii and DC. Switch between the full US, Lower 48, Alaska and Hawaii or pick a state from Map coverage. Demand, generation and market data retain their own footprints. An outline gives no assurance of current service at a particular address.

Use **Boundary source** to isolate the eight state and city sources below. Other outlines come from the [archived HIFLD retail territories](https://www.arcgis.com/home/item.html?id=597555ce8e4a4892a030784a7c657fdd) credited to Oak Ridge National Laboratory and DOE CESER. This public-use copy was archived in 2025. We use rows marked 2022. Source maps may rely on Census places or urban areas and can predate mergers. Original labels appear on profiles. This is an independent geographic reference, without a claim of accuracy or present-day franchise rights.

1. Verify SHA-256, pagination and unique identifiers for the 2,931 source features. Match exact numeric utility IDs only. Retain state and city shapes in preference to historical estimates.
2. Clip each historic polygon to its profile state. Require 95% planar overlap with the union of its reporting counties. Validate seven city points across the country. State files simplify the archival additions with at most 1% area drift.
3. Keep 17 legacy or missing Alaska county labels separate. Twelve profiles have no current county match. Use [Census place reference points](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html) to check these. Require the archived shape to contain the reference point and cover at most one square degree. Seven fail and show a community dot. A dot is neither a customer location nor a service polygon.
4. Of 198 profiles without a usable outline, 191 retain reporting counties and seven have a reference point only. No nearest-provider assignment is made.

### State and city sources

The [City of Austin service area](https://datahub.austintexas.gov/Locations-and-Maps/UTILITIESCOMMUNICATION_austin_energy_service_area/w5fd-ctq4) is a public-domain geographic reference with a December 2023 geometry vintage. The build checks the utility name, shape, coverage of downtown Austin, exclusion of central Georgetown and overlap of at least 95% with reporting counties. Check exceptions with [Austin Energy](https://austinenergy.com/about/company-profile/electric-system/service-area-map). A point inside the service territory can be outside city limits.

All Texas profiles link to the [Texas commission](https://gis.puc.texas.gov/). Its digital viewer is approximate. Consult the commission's scanned county maps and subsequent orders for approved boundaries. This build excludes the statewide layers carrying third-party terms. Profile links let users open additional utility maps directly without sharing a search address.

### Browse service areas

Select **Utilities → Map coverage → All published service areas** or use `?region=national&utilities=1&areas=us`. Replace `us` with any two-letter state code or dc to open a state view. Choose **Reporting counties** to restore the full directory. The profile counts below describe matched utility-state records. They say nothing about the fraction of land, customers or load served.

| State | State or city sources only | Source and scope                                                                                                                                                                                                                                                                                                        |
| ----- | -------------------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ia    |                  175 / 182 | [Iowa Utilities Board](https://www.arcgis.com/home/item.html?id=8352a5af1f854f0ab6138e2c6d26b2f3), CC BY. One source row with no geometry (1170) contributes no area.                                                                                                                                                   |
| mn    |                  158 / 170 | [Minnesota Commerce](https://mn.gov/puc/activities/maps/), January 2026. See below.                                                                                                                                                                                                                                     |
| in    |                  106 / 119 | [Indiana Utility Regulatory Commission](https://www.arcgis.com/home/item.html?id=9573d22f7d544b6d82e4c4c483868d52). Visual guide only. See [Indiana GIS law](https://www.in.gov/gis/indiana-gis-law/) and the [AES Indiana name change](https://www.aesindiana.com/aes-indiana-history).                                |
| ky    |                    57 / 59 | [Kentucky Public Service Commission](https://www.arcgis.com/home/item.html?id=4b3dabc379344a39bd4a4c320a00c506), CC0. Verify critical information independently.                                                                                                                                                        |
| mi    |                    52 / 58 | [State of Michigan](https://www.arcgis.com/home/item.html?id=0e5d879b789d496f96d7dba37259b9bd), public record provided as is.                                                                                                                                                                                           |
| ut    |                    32 / 51 | [UGRC, UDPU, Rocky Mountain Power, Murray City, City of Hurricane, Heber Light and Power](https://www.arcgis.com/home/item.html?id=92916071272248d48dcd546dd2ec72ec), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [PacifiCorp](https://www.pacificorp.com/about.html) uses Rocky Mountain Power in Utah. |
| vt    |                    14 / 17 | [Vermont Department of Public Service](https://www.arcgis.com/home/item.html?id=3c32cb858027401a8505fc4b04848544). Generalized open geodata. Consult PUC paper maps and legal records for actual boundaries.                                                                                                            |
| tx    |                    1 / 150 | City of Austin. The federal archive supplies 141 additional Texas estimates.                                                                                                                                                                                                                                            |

The six additional state files were retrieved on December 28, 2026. This is a retrieval date. Publishers update their records independently. No publisher warrants accuracy or endorses this adaptation. State links include terms, credits and limitations. For an address, verify the provider and eligibility directly.

- `service_areas.py` pins the public queries, hashes and row counts. It groups disconnected parts by trimmed provider name and keys reviewed associations by the lowest publisher object ID in each group. A source change requires rechecking all names and EIA IDs. The build never picks the closest spelling or polygon.
- Validate positive polygon area, unique destinations and at least 95% planar overlap with reporting counties. Twelve city reference points cover the six new states. Unassigned records, uncertain associations and failed county matches remain outside the published view.
- Some sources encode interior rings as nested shells. Repair invalid input with GEOS and compare the result against signed ring area within 0.01% plus a small numerical floor. Combine disconnected pieces. Kentucky detail uses topology-preserving simplification at 0.00007 degrees with a 1% area limit.
- The national preview simplifies each outline at 0.012 degrees with finer fallbacks and an 8% area limit. Generalization can introduce small gaps or overlaps between neighbors. Select a utility to load state detail. State files are separate so browsing one state does not download every polygon.
- For a new state-published source, add a reviewed source, attribution, regression points and explicit profile associations. Update `eia.AREA_FILES`, `web/utilityData.ts`, route tests and this coverage table. Confirm the full compressed response fits the hosting limit.

### Minnesota

In **Utilities**, choose **Map coverage → Minnesota** or open the map with `?region=national&utilities=1&areas=mn`. Select a colored polygon to open its utility. Colors distinguish adjacent areas where possible and carry no quantitative meaning. Return to reporting counties to see the full directory.

[Minnesota Commerce published 181 areas on January 6, 2026](https://www.arcgis.com/sharing/rest/content/items/f1b545bcc02f42fcb9b9eada85c32494/info/metadata/metadata.xml?format=default&output=html). The map relates 158 of those features to 158 Minnesota EIA profiles, including the original two pilot areas. The state outlines are geographic references and can change. Review the [state maps](https://mn.gov/puc/activities/maps/) and [MnGeo disclaimer](https://mn.gov/mngeo/gis-data-and-maps/disclaimer.jsp). The state and its agencies do not warrant accuracy, completeness or fitness for a particular use.

- Read the full-resolution service response. Reducing decimal precision before validation damaged small rings in seven features. Both the state source and EIA files are checksum pinned.
- Review `MN_MATCHES` against both publisher names and EIA names whenever either source changes. The table maps a state object ID to exactly one utility ID. Check supplier class, polygon validity, at least 95% planar overlap with reported counties and reference points for Rochester, Austin, Minneapolis and Duluth. [Minnesota utility names](https://www.house.mn.gov/hrd/pubs/ss/ssegutil.pdf#page=2) explain the Northern States Power / Xcel and ALLETE / Minnesota Power matches.
- Exclude joint areas, unmatched identities, partial areas and failed checks from the state source. The historical filter can show an independent estimate for some of those utilities. For example, both City of Staples features are held back, and the City of Kandiyohi is separate from the cooperative. A blank area does not imply lack of electricity service.
- The directory indicates a separate state file through `territoryFile`. The browser downloads it only for a relevant map selection. Packaging and the viewer check its profile keys before use. A failed download offers a retry. Keep the state file within the public response limit.
- Iowa profiles without a match retain an external state reference. Wisconsin, New York, Florida, Massachusetts and Oregon offer external state lookups only.

### Rates and incentives

The archive adapts the [OpenEI Utility Rate Database](https://data.openei.org/submissions/5) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The builder selects approved records with a matching EIA ID, effective date through the snapshot date and no listed end date. It extracts first-meter monthly amounts and uniform base charges. For 10,307 other records it displays ordered period and tier base energy rates when units and limits are usable. Time windows and adjustments still require the full source. A missing end date does not establish current availability. Open the original record for time periods, demand, tiers and adjustments.

The [PUCT reports](https://ftp.puc.texas.gov/public/puct-info/industry/electric/rates/tdr/tdu/) provide December 1, 2026 residential delivery examples for Oncor, CenterPoint, TNMP and AEP Texas Central and North. Keep the published totals where the unit price is rounded. Retail supply costs extra. The [Austin estimate](https://austinenergy.com/rates/residential-rates) uses inside-city residential tiers, a monthly charge and five adjustments. It excludes taxes, special plans, credits and solar. The [CoServ notice](https://www.coserv.com/what-to-expect-on-your-december-2026-bill/) gives a dated per-kWh price. Provider links and program summaries in `web/utilityEvidence.ts` were checked in December 2026. Review these alongside the monthly examples as sources change.

The Minnesota examples use [Xcel’s regular plan](https://mn.my.xcelenergy.com/s/billing-payment/residential-rates/residential-plan), [Connexus residential charges](https://www.connexusenergy.com/residential/billing-and-rates/rates-and-conditions), [Minnesota Power’s residential rate](https://www.mnpower.com/ResidentialRates) and [Otter Tail Rate 101](https://www.otpco.com/pricing/minnesota-pricing/residential-rate-summary-mn/). Each card identifies the specific components shown. Check current adjustments before estimating bills. Utility profiles link to program rules, including Dakota Electric’s solar incentive.

The additional examples include Ames, AES Indiana, Consumers Energy, LG&E, Kentucky Utilities, Rocky Mountain Power and Green Mountain Power. AES is a dated 2024 example. The Ames sustainability grant is municipal and the Utah battery program is for commercial and industrial customers. Use each provider link to check the tariff edition, eligibility, enrollment windows and available funding.

### Infrastructure

Regional asset search checks filed owners, OpenStreetMap owner tags and operators, with separate labels. The 2014 Blackhawk–Hazleton agreement covers joint ownership on the western portion. It does not justify assigning every mapped segment to one party. The Cavendish record comes from a draft plan. Profile-only records have no location link until a map reference can be verified.

The 2025 [FERC Form 1](https://www.ferc.gov/sites/default/files/2020-04/form-1.pdf) inventory uses [Catalyst Cooperative PUDL](https://docs.catalyst.coop/pudl/en/v2026.10.0/data_dictionaries/pudl_db.html). Start with schedule 422 respondents, require unambiguous PUDL and EIA associations and use the latest annual schedule 426 filing for each matched respondent. The explicit Oncor exception requires both XBRL code C001486 and the exact respondent name for EIA 44372. Respondents may report leased and shared assets. Coverage excludes utilities without a matched transmission respondent.

OpenStreetMap operator and owner tags describe separate community reports. Dated filings are linked independently. A map annotation requires the exact way reference, source name, asset type and voltage where specified. A historical corridor reference does not establish title for a particular span. A mismatch suppresses the annotation. Rebuild regional map data with `prepare.py` to include new OSM owner tags.

### Additional ownership and incentive records

- The [2018 public-use transmission archive](https://www.arcgis.com/home/item.html?id=8f4b292f634b4ca496e29d2ff75bebe3) credits ORNL, LANL, INL and NGA HSIP. We show 27,974 historical owner labels with endpoints and source feature IDs for 213 matched utility IDs across their states. The code uses unique exact names and reviewed aliases. It omits proposed, inactive and construction rows. An unknown status can remain. These rows are separate from modern FERC filings and do not assign substation title.
- The EIA-860 plant sheet names the transmission or distribution system owner. Match its ID and owner state to show 15,678 plant connections for 1,071 profiles. This does not establish individual line or station title. Circuit totals come from EIA-861 Distribution Systems.
- The [DOE Alternative Fuels Data Center](https://afdc.energy.gov/laws/utility-incentives) index supplies residential and non-residential charging topics. The build validates the parsed public index and uses a reviewed profile crosswalk. Linked utility programs may span multiple states. Verify current local eligibility. Additional program sources include [Hawaii Energy](https://hawaiienergy.com/for-homes/rebates/), [NorthWestern Energy](https://rates.northwesternenergy.com/billing-payment/ways-to-save/rebates-incentives) and [Rhode Island Energy](https://www.rienergy.com/site/ways-to-save/save-money-with-rebates-and-incentives/electric-heating-and-cooling).
- 2025 EIA records add solar net metering activity on 918 profiles, demand response enrollment, peak savings and sector incentive spending where available. These are historical reports, independent of eligibility.

## Reproduce the snapshot

Run `uv run --locked --group build python utilities.py` from the project root before local exploration or packaging. The build verifies source checksums, keeps raw files in the ignored cache and writes `.cache/utilities.json.gz`. The map fetches this file on demand. The same command writes `.cache/utility-areas-<code>.json.gz` for the national preview and 51 state or district files. Austin also stays in the directory. Only profile pages request the two additional snapshots, `.cache/utility-rates.json.gz` and `.cache/utility-wires.json.gz`. Use `--core-only` for local map development to skip both supplemental builds and leave any existing supplements untouched. Hosted packaging requires the full build. Some URLs track the latest release. If a checksum changes, review the new data, terms, date and coverage before updating pins in `utilities.py` or `utility_supplements.py`. A directory failure leaves the rest of the grid available. No private records, utility credentials or address lookups are required.

- [EIA-861](https://www.eia.gov/electricity/data/eia861/) from [PUDL archive 23241340](https://zenodo.org/records/23241340). Use 2025 Service Territory as the membership table and join utility ID plus state. The 2,904 IDs have 3,096 state profiles across 50 states and DC. The 11,785 mapped county associations use [Census cartographic files](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html) from 2024 and 2021 in Connecticut for legacy reporting counties. Preserve independent city suffixes. Omit the duplicate legacy Bedford City entry where the same utility already reports Bedford County. A filled county indicates distribution equipment somewhere in the county.
- Keep bundled sales (A), delivery (C) and short-form totals separate. Preserve each balancing authority and imputation flag where available. Calculate cents per kWh as 100 times revenue in thousands of dollars divided by positive MWh. A delivery figure omits competitive supply charges. Never use these annual averages as quotes. Reliability figures separate event definitions and standards.
- Energy Efficiency and Demand Response show reported customer incentive spending in dollars and annual energy savings. Efficiency figures are incremental for the reporting year. Dynamic Pricing shows reported sectors. Missing schedules do not establish absence. Provider links in `web/utilityData.ts` are manually selected. Verify program year, funding, class and service eligibility with each provider.
- [EIA-860](https://www.eia.gov/electricity/data/eia860/) from [PUDL archive 22710654](https://zenodo.org/records/22710654). Match the operable generator schedule to ownership by plant code and generator ID. Keep reported fractional interests. Attribute 100% to the operator only for sole ownership code S without a listed share. ID-level assets span states and may differ from the newer EIA-860M map. Do not sum repeats across profiles. Distribution and transmission asset owners require separate evidence.

## Find a coverage gap

After a full build, run `uv run --locked --group build python utility_coverage.py`. Add `--state TX --gaps outline` to list Texas profiles without polygons. Use `--gaps local` to include profiles with only historical estimates. Other filters include schedules, programs, charging, connections, lines and ferc. A gap means the dataset has no matching record. It cannot establish that a program or asset does not exist.

The table counts profiles with evidence by source, including cross-state records for schedules, historical owner labels and FERC filings. Local means state or city geometry, archive means federal estimates, and missing means neither. Programs are EIA activity reports and charging refers to the DOE index.

| State | profiles | local | archive | missing | schedules | programs | charging | connections | lines | ferc |
| ----- | -------: | ----: | ------: | ------: | --------: | -------: | -------: | ----------: | ----: | ---: |
| AK    |       66 |     0 |      56 |      10 |        55 |        6 |        3 |          32 |     2 |    2 |
| AL    |       61 |     0 |      58 |       3 |        51 |       34 |        1 |           5 |     1 |    1 |
| AR    |       36 |     0 |      32 |       4 |        32 |       23 |        2 |          24 |     4 |    4 |
| AZ    |       42 |     0 |      39 |       3 |        30 |       15 |        4 |          13 |     5 |    4 |
| CA    |       61 |     0 |      56 |       5 |        45 |       32 |       19 |          31 |     9 |    4 |
| CO    |       59 |     0 |      56 |       3 |        56 |       30 |        7 |          26 |    11 |    3 |
| CT    |       11 |     0 |      10 |       1 |         9 |        6 |        3 |           8 |     1 |    2 |
| DC    |        1 |     0 |       1 |       0 |         1 |        1 |        1 |           1 |     0 |    1 |
| DE    |       11 |     0 |      10 |       1 |        11 |        6 |        2 |           5 |     1 |    1 |
| FL    |       52 |     0 |      50 |       2 |        46 |       37 |        6 |          21 |     2 |    3 |
| GA    |       97 |     0 |      93 |       4 |        91 |       53 |        8 |          15 |     2 |    1 |
| HI    |        4 |     0 |       4 |       0 |         4 |        4 |        0 |           4 |     0 |    0 |
| IA    |      182 |   175 |       5 |       2 |       152 |       20 |        1 |          64 |     5 |    2 |
| ID    |       32 |     0 |      28 |       4 |        27 |       11 |        1 |           9 |     7 |    3 |
| IL    |       72 |     0 |      69 |       3 |        63 |       23 |        6 |          35 |     3 |    2 |
| IN    |      119 |   106 |      11 |       2 |        93 |       37 |        6 |          45 |     3 |    3 |
| KS    |      150 |     0 |     145 |       5 |       118 |       14 |        1 |          51 |     3 |    3 |
| KY    |       59 |    57 |       1 |       1 |        55 |       39 |        1 |          10 |     5 |    3 |
| LA    |       38 |     0 |      28 |      10 |        31 |       19 |        4 |          10 |     2 |    4 |
| MA    |       46 |     0 |      45 |       1 |        41 |       20 |       12 |          29 |     1 |    3 |
| MD    |       12 |     0 |      11 |       1 |        11 |        8 |        4 |           9 |     4 |    4 |
| ME    |        9 |     0 |       9 |       0 |         6 |        5 |        1 |           5 |     1 |    2 |
| MI    |       58 |    52 |       5 |       1 |        53 |       30 |        7 |          30 |     8 |    3 |
| MN    |      170 |   158 |       9 |       3 |       158 |       43 |       12 |          66 |     5 |    3 |
| MO    |      132 |     0 |     127 |       5 |       112 |       43 |        6 |          32 |     5 |    4 |
| MS    |       50 |     0 |      33 |      17 |        41 |       34 |        2 |          11 |     1 |    2 |
| MT    |       37 |     0 |      30 |       7 |        31 |        9 |        0 |           9 |     8 |    3 |
| NC    |      109 |     0 |     102 |       7 |        98 |       38 |        5 |          56 |     5 |    2 |
| ND    |       38 |     0 |      34 |       4 |        25 |       11 |        1 |          12 |     5 |    3 |
| NE    |      150 |     0 |     149 |       1 |       134 |       26 |        2 |          49 |    14 |    0 |
| NH    |        9 |     0 |       8 |       1 |         8 |        4 |        1 |           5 |     1 |    1 |
| NJ    |       14 |     0 |      14 |       0 |        13 |        5 |        3 |           6 |     2 |    4 |
| NM    |       32 |     0 |      28 |       4 |        28 |       16 |        2 |          19 |     5 |    3 |
| NV    |       19 |     0 |      17 |       2 |        16 |        6 |        2 |           7 |     6 |    3 |
| NY    |       61 |     0 |      57 |       4 |        47 |       10 |        7 |          15 |     5 |    5 |
| OH    |      117 |     0 |     108 |       9 |        92 |       22 |        8 |          44 |     4 |    7 |
| OK    |       95 |     0 |      81 |      14 |        73 |       27 |        5 |          12 |     5 |    3 |
| OR    |       43 |     0 |      38 |       5 |        40 |       22 |        5 |          16 |     9 |    3 |
| PA    |       57 |     0 |      52 |       5 |        49 |       18 |        2 |          17 |     2 |    3 |
| RI    |        3 |     0 |       3 |       0 |         3 |        3 |        0 |           3 |     0 |    1 |
| SC    |       46 |     0 |      42 |       4 |        34 |       24 |        2 |          18 |     2 |    3 |
| SD    |       72 |     0 |      67 |       5 |        61 |       14 |        1 |           9 |     9 |    4 |
| TN    |       87 |     0 |      77 |      10 |        76 |       73 |        3 |          21 |     1 |    2 |
| TX    |      150 |     1 |     141 |       8 |       118 |       69 |       10 |          34 |    74 |    6 |
| UT    |       51 |    32 |      19 |       0 |        43 |       15 |        1 |          20 |    11 |    1 |
| VA    |       32 |     0 |      31 |       1 |        30 |       18 |        4 |          22 |     5 |    3 |
| VT    |       17 |    14 |       3 |       0 |        16 |        3 |        4 |          11 |     0 |    1 |
| WA    |       63 |     0 |      58 |       5 |        54 |       36 |        7 |          24 |    14 |    3 |
| WI    |      118 |     0 |     111 |       7 |       117 |       66 |       10 |          38 |     3 |    3 |
| WV    |       10 |     0 |       9 |       1 |         9 |        4 |        1 |           4 |     5 |    5 |
| WY    |       36 |     0 |      33 |       3 |        32 |        9 |        1 |           9 |     6 |    3 |
| US    |     3096 |   595 |    2303 |     198 |      2639 |     1141 |      207 |        1071 |   292 |  142 |

## Contribute

For each new boundary, document publisher, redistribution terms, effective date, matching EIA IDs, exception policy and regression points. Fail closed when the upstream geometry changes. For tariffs and incentives, include the provider URL, eligible sectors, dates and review evidence. Keep restricted data, personal account records and generated assets out of git. The MIT license covers code. Upstream data retains its own terms.
