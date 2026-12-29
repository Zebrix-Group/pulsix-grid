# Electric utilities

Open [Utilities](https://pulsixenergy.ai/grid/map/?region=national&utilities=1) or use **Layers → Utilities** on any regional map. Search by name, EIA number or county. The filters narrow the directory independently of the market demand charts. Click a reporting county to see all the matching providers there. Market declarations are incomplete, especially on the short form. State and utility selections do not establish the supplier for an address.

Select **Rates, incentives & assets** for a shareable profile, for example [Austin Energy](https://pulsixenergy.ai/grid/map/?utility=1015-TX&region=texas). On small screens reopen Layers after the map zooms. Gold rings identify plants associated with the selected utility in the annual inventory. They use a separate layer independent of technology and market filters. A single plant can have several operators or owners at the generator level.

## Texas and national coverage

The December 28, 2026 build adds the following sources to the Lower 48 and DC directory. A profile belongs to one state. An EIA utility ID can appear in several states.

| Evidence | Coverage | How to use it |
| --- | --- | --- |
| Publisher service areas | Austin Energy in Texas and 158 of 170 Minnesota profiles | Select a profile to see its outline. Unmatched profiles show reporting counties. |
| Rate schedules | 27,298 records for 2,410 IDs across 2,580 profiles, including 118 of 150 Texas profiles | Filter by sector and open a schedule for full terms. An ID match can include other states, historical plans and third-party rates. |
| Local residential examples | Seven Texas and four Minnesota residential examples | Check the date, service type, adjustments and territory on each card. |
| Incentive terms | 11 Texas and five Minnesota profiles with provider sources | Confirm enrollment, contractor rules and funding. Annual EIA incentive totals describe program spending. |
| FERC Form 1 | 17,598 line and 35,397 substation rows for 101 matched IDs, six in Texas | Search reported endpoints or station labels. Equipment can repeat within a facility. |
| Ownership filings | Five Texas, three Minnesota and one South Dakota station plus three Texas corridors | Open a source for the nature and date of the interest. Nine stations and five ways on one corridor have map matches. |

### Boundaries

The [City of Austin service area](https://datahub.austintexas.gov/Locations-and-Maps/UTILITIESCOMMUNICATION_austin_energy_service_area/w5fd-ctq4) is a public-domain geographic reference with a December 2023 geometry vintage. The build checks the utility name, shape, coverage of downtown Austin, exclusion of central Georgetown and overlap of at least 95% with reporting counties. Check exceptions with [Austin Energy](https://austinenergy.com/about/company-profile/electric-system/service-area-map). A point inside the service territory can be outside city limits.

All Texas profiles link to the [Texas commission](https://gis.puc.texas.gov/). Its digital viewer is approximate. Consult the commission's scanned county maps and subsequent orders for approved boundaries. This build excludes the statewide layers carrying third-party terms. Profile links let users open additional utility maps directly without sharing a search address.

### Minnesota and other states

In **Utilities**, choose **Explore Minnesota service areas** or open the map with `?region=national&utilities=1&areas=mn`. Select a colored polygon to open its utility. Colors distinguish adjacent areas where possible and carry no quantitative meaning. Return to reporting counties to see the full directory.

[Minnesota Commerce published 181 areas on January 6, 2026](https://www.arcgis.com/sharing/rest/content/items/f1b545bcc02f42fcb9b9eada85c32494/info/metadata/metadata.xml?format=default&output=html). The map relates 158 of those features to 158 Minnesota EIA profiles, including the original two pilot areas. The state outlines are geographic references and can change. Review the [state maps](https://mn.gov/puc/activities/maps/) and [MnGeo disclaimer](https://mn.gov/mngeo/gis-data-and-maps/disclaimer.jsp). The state and its agencies do not warrant accuracy, completeness or fitness for a particular use.

- Read the full-resolution service response. Reducing decimal precision before validation damaged small rings in seven features. Both the state source and EIA files are checksum pinned.
- Review `MN_MATCHES` against both publisher names and EIA names whenever either source changes. The table maps a state object ID to exactly one utility ID. Check supplier class, polygon validity, at least 95% planar overlap with reported counties and reference points for Rochester, Austin, Minneapolis and Duluth. [Minnesota utility names](https://www.house.mn.gov/hrd/pubs/ss/ssegutil.pdf#page=2) explain the Northern States Power / Xcel and ALLETE / Minnesota Power matches.
- Leave gaps for joint areas, unmatched identities, partial areas and failed checks. For example, both City of Staples features are held back, and the City of Kandiyohi is separate from the cooperative. A blank area does not imply lack of electricity service.
- The directory indicates a separate state file through `territoryFile`. The browser downloads it only for a relevant map selection. Packaging and the viewer check its profile keys before use. A failed download offers a retry. Keep the state file within the public response limit.
- Iowa, Wisconsin, New York, Florida, Massachusetts and Oregon have external state references on 502 profiles. Their maps and provider searches have different scopes. No third-party polygons from those links are bundled.

### Rates and incentives

The archive adapts the [OpenEI Utility Rate Database](https://data.openei.org/submissions/5) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The builder selects approved records with a matching EIA ID, effective date through the snapshot date and no listed end date. It extracts first-meter monthly amounts and uniform base energy charges where applicable. A missing end date does not establish current availability. Open the original record for time periods, demand, tiers and adjustments.

The [PUCT reports](https://ftp.puc.texas.gov/public/puct-info/industry/electric/rates/tdr/tdu/) provide December 1, 2026 residential delivery examples for Oncor, CenterPoint, TNMP and AEP Texas Central and North. Keep the published totals where the unit price is rounded. Retail supply costs extra. The [Austin estimate](https://austinenergy.com/rates/residential-rates) uses inside-city residential tiers, a monthly charge and five adjustments. It excludes taxes, special plans, credits and solar. The [CoServ notice](https://www.coserv.com/what-to-expect-on-your-december-2026-bill/) gives a dated per-kWh price. Provider links and program summaries in `web/utilityEvidence.ts` were checked in December 2026. Review these alongside the monthly examples as sources change.

The Minnesota examples use [Xcel’s regular plan](https://mn.my.xcelenergy.com/s/billing-payment/residential-rates/residential-plan), [Connexus residential charges](https://www.connexusenergy.com/residential/billing-and-rates/rates-and-conditions), [Minnesota Power’s residential rate](https://www.mnpower.com/ResidentialRates) and [Otter Tail Rate 101](https://www.otpco.com/pricing/minnesota-pricing/residential-rate-summary-mn/). Each card identifies the specific components shown. Check current adjustments before estimating bills. Utility profiles link to program rules, including Dakota Electric’s solar incentive.

### Infrastructure

The 2025 [FERC Form 1](https://www.ferc.gov/sites/default/files/2020-04/form-1.pdf) inventory uses [Catalyst Cooperative PUDL](https://docs.catalyst.coop/pudl/en/v2026.10.0/data_dictionaries/pudl_db.html). Start with schedule 422 respondents, require unambiguous PUDL and EIA associations and use the latest annual schedule 426 filing for each matched respondent. The explicit Oncor exception requires both XBRL code C001486 and the exact respondent name for EIA 44372. Respondents may report leased and shared assets. Coverage excludes utilities without a matched transmission respondent.

OpenStreetMap operator and owner tags describe separate community reports. Dated filings are linked independently. A map annotation requires the exact way reference, source name, asset type and voltage where specified. A historical corridor reference does not establish title for a particular span. A mismatch suppresses the annotation. Rebuild regional map data with `prepare.py` to include new OSM owner tags.

## Reproduce the snapshot

Run `uv run --locked --group build python utilities.py` from the project root before local exploration or packaging. The build verifies source checksums, keeps raw files in the ignored cache and writes `.cache/utilities.json.gz`. The map fetches this file on demand. The same command also writes `.cache/utility-areas-mn.json.gz` for the Minnesota view. Only profile pages request the two additional snapshots, `.cache/utility-rates.json.gz` and `.cache/utility-wires.json.gz`. Use `--core-only` for local map development to skip both supplemental builds and leave any existing supplements untouched. Hosted packaging requires the full build. Some URLs track the latest release. If a checksum changes, review the new data, terms, date and coverage before updating pins in `utilities.py` or `utility_supplements.py`. A directory failure leaves the rest of the grid available. No private records, utility credentials or address lookups are required.

- [EIA-861](https://www.eia.gov/electricity/data/eia861/) from [PUDL archive 23241340](https://zenodo.org/records/23241340). Use 2025 Service Territory as the membership table and join utility ID plus state. The 2,834 IDs have 3,026 state profiles across the Lower 48 and DC. The 11,713 mapped county associations use [Census cartographic files](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html) from 2024 and 2021 in Connecticut for legacy reporting counties. Preserve independent city suffixes. Omit the duplicate legacy Bedford City entry where the same utility already reports Bedford County. A filled county indicates distribution equipment somewhere in the county.
- Keep bundled sales (A), delivery (C) and short-form totals separate. Preserve each balancing authority and imputation flag where available. Calculate cents per kWh as 100 times revenue in thousands of dollars divided by positive MWh. A delivery figure omits competitive supply charges. Never use these annual averages as quotes. Reliability figures separate event definitions and standards.
- Energy Efficiency and Demand Response show reported customer incentive spending in dollars and annual energy savings. Efficiency figures are incremental for the reporting year. Dynamic Pricing shows reported sectors. Missing schedules do not establish absence. Provider links in `web/utilityData.ts` are manually selected. Verify program year, funding, class and service eligibility with each provider.
- [EIA-860](https://www.eia.gov/electricity/data/eia860/) from [PUDL archive 22710654](https://zenodo.org/records/22710654). Match the operable generator schedule to ownership by plant code and generator ID. Keep reported fractional interests. Attribute 100% to the operator only for sole ownership code S without a listed share. ID-level assets span states and may differ from the newer EIA-860M map. Do not sum repeats across profiles. Distribution and transmission asset owners require separate evidence.

## Contribute

For each new boundary, document publisher, redistribution terms, effective date, matching EIA IDs, exception policy and regression points. Fail closed when the upstream geometry changes. For tariffs and incentives, include the provider URL, eligible sectors, dates and review evidence. Keep restricted data, personal account records and generated assets out of git. The MIT license covers code. Upstream data retains its own terms.
