# Utility public data integrations

Pulsix Grid can connect regional grid conditions to utility service, local demand and distributed generation. Start with the two public endpoints below. Both returned data in a local read test on December 28, 2026. This release adds links from relevant utility profiles. The adapters and hosted data products described here are proposed.

## First two pilots

### 1. Bonneville Power Administration · Pacific Northwest

**Question.** How quickly is renewable output changing, and which resources are moving with it?

The [BPA operations chart](https://transmission.bpa.gov/business/operations/wind/baltwg3.aspx) links to a [rolling seven-day tab-separated file](https://transmission.bpa.gov/business/operations/wind/baltwg3.txt). We observed Pacific local timestamps every five minutes, load, combined variable generation (VER), hydro, fossil/biomass, interchange and nuclear. Values are MW. The file includes future timestamps with blank values.

- Start a local collector at five-minute intervals. Find the header by required field names, check units in the preamble and retain the file update time. Parse America/Los_Angeles with explicit daylight-saving handling. Quarantine ambiguous intervals unless source order disambiguates them. Keep blanks null, retain negative interchange, ignore future intervals and upsert corrections.
- Render one balancing-area chart with a source link from BPA profiles including Oregon and Washington. Plot the 15-minute change in load minus VER, alongside hydro and interchange. Label the change in MW. Preserve the publisher's interchange direction. Keep VER combined. Use interval energy only when durations and averaging conventions are established.
- BPA explicitly includes resources owned by others and excludes some loads. Never spread this series across service territories, count it five times across its state profiles, infer ownership or sum it with overlapping regional data.
- Show the last observed interval and flag stale after three missed intervals. Compare against matching EIA-930 hours for quality checks. Confirm terms covering public display, retained history and downstream JSON separately before hosting.

### 2. New York utility demand and distributed solar

**Question.** Which counties are adding solar while their monthly electricity use grows?

The [NYSERDA Utility Energy Registry](https://data.ny.gov/Energy-Environment/Utility-Energy-Registry-Monthly-County-Energy-Use-/46pe-aat9) reports monthly utility data. A [read-only JSON sample](https://data.ny.gov/resource/46pe-aat9.json?data_class=electricity&%24limit=1) returned a utility label, five-digit county FIPS, period, metric code, value, units and account count. We observed a Central Hudson onsite solar capacity record in MW. Review the [Open NY terms](https://data.ny.gov/dataset/OPEN-NY-Terms-Of-Use/77gx-ii52) and dataset notes before release.

- Check metadata weekly for changes. Page the electricity stream in a stable order, recheck the source revision after paging and reload affected periods on correction. Keep leading zeroes in FIPS. Retain the original data field, unit, stream, class, utility label and registry ID. Independently review the mapping to EIA IDs, including renamed and aggregated utilities.
- Publish a county layer with a month selector, one metric at a time, and a linked utility trend. Compare the same month a year earlier only when definitions, units, periods and geography match. Separate generation capacity in MW from consumption in MWh. Avoid summing overlapping totals and sectors.
- Preserve suppressed cells and unknowns. Do not derive them by subtracting nearby totals. Never extrapolate a county total to a building, infer sales from a partial service area or use a county as a franchise polygon. Missing utility coverage must remain visible.

## Additional opportunities

| Publisher and evidence | Product use | Access and release decision |
| --- | --- | --- |
| [Con Edison hosting capacity](https://www.coned.com/en/business-partners/hosting-capacity) | Screen potential solar and storage projects using the utility's published capacity analysis. | Public viewer and attribute downloads. Start with a link. Check new vintages monthly. Require rights and appropriate aggregation before redistributing. Results are screening estimates and confer no interconnection approval. |
| [PG&E Grid Resource Integration Portal](https://www.pge.com/en/about/doing-business-with-pge/interconnections/distributed-resource-planning-data-and-maps.html) | Compare distribution planning needs, forecasts and hosting capacity with local growth. | Maps, downloads and API. Confirm account, access and export conditions per dataset. Keep portal data out of public files pending review. |
| [California Energy Commission MIDAS](https://www.energy.ca.gov/proceedings/market-informed-demand-automation-server-midas) | Compare time-varying retail prices, emissions signals and Flex Alerts with flexible building load. | Registration required. Use utility, rate identifier, effective dates and customer class. Retrieve day-ahead and check revisions within approved limits. A rate signal alone cannot reconstruct a bill. |
| [ComEd Hourly Pricing API](https://hourlypricing.comed.com/hp-api/) and [API terms](https://hourlypricing.comed.com/comed-hourly-pricing-apis-terms-of-service/) | Compare hourly price exposure with five-minute volatility for participating customers. | Link only. Review API and upstream market rights. Do not publish restricted PJM data or derivatives via a utility adapter, cached response or model. |
| [ORNL EAGLE-I historical outages](https://impact.ornl.gov/en/datasets/eagle-i-power-outage-data-2014-2022/) | Backtest storm warnings against historical county customer interruptions at 15-minute intervals. | Derived from public utility maps. Check each release's terms. Keep customer counts separate from event counts. Coverage gaps and outages are different states. Use an authorized event feed for live operations. |
| [Green Button Connect My Data](https://www.greenbuttonalliance.org/green-button-connect-my-data-cmd) | Compare a consenting building's meter intervals with weather and tariff periods. | Private only. Require customer authorization, revocation, least privilege and tenant isolation. Never package credentials, addresses, customer intervals or building locations with the public viewer. |

## Contributor contract

1. Start with a source record. Record publisher, canonical citation, endpoint, attribution, geographic scope, cadence, timezone, revision policy, access method, terms URL and review date. Default to link only. Explicitly clear storage, display, public JSON, bulk export and model use separately. The code license does not license upstream data.
2. Emit typed records with source ID, original entity key, geography type and ID, metric, unit, interval start and end, observed or forecast status, issue time where applicable, retrieval time, revision and quality flags. Use UTC instants for subdaily series and local calendar periods for monthly statistics. Keep source values and transformations traceable.
3. Use a fixed allowlist and bounded server-side fetches with timeouts, conditional requests when available, backoff and a last-known-good snapshot. Never pass arbitrary user URLs to collectors. Reject unexpected schema changes, swapped coordinates, impossible units and duplicate conflicting keys. Keep credentials and restricted outputs outside public packaging.
4. Provide a data-only layer through [the layer SDK](web/layers/sdk.ts) or a chart linked from [utility pages](web/Utilities.tsx). Carry the actual observation time, source and limitations. Refreshes must preserve map selection. Show stale and unavailable states explicitly. Do not substitute zero for missing values.
5. Test synthetic fixtures for daylight-saving transitions, blank future intervals, revisions, suppression, aliases, unit changes, overlapping regions and upstream failure. Hold out observations that arrived after the forecast issue time. Compare only aligned geographies and horizons. Require a test that a restricted source cannot reach the public bundle or JSON routes.

## First acceptance tests

- A BPA file with only future blanks produces no latest reading. A revised historical row replaces its prior value without duplicating the interval.
- A New York county split between utilities shows the selected utility and the reported month. Suppressed cells remain hidden under all filters and exports.
- The public map remains usable without credentials and during an upstream outage. Every visible value links to its publisher. A rights withdrawal disables the public endpoint and removes the source from the next build.
