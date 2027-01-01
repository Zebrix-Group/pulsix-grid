# Direct market reports · preview

Build the [regional maps](README.md) and start the local viewer. Open [CAISO](http://127.0.0.1:4178/?region=caiso), [NYISO](http://127.0.0.1:4178/?region=nyiso), [ISO-NE](http://127.0.0.1:4178/?region=isone) or [PJM](http://127.0.0.1:4178/?region=pjm). In **Latest**, open the market's **reports** panel and choose a pricing location. Changing the NYISO zone changes both energy and reserves. Other markets have separate reserve areas. A hub or zone selection does not assign a price to a mapped building.

## Coverage

| Operator and source | Energy in USD/MWh | Reserve products | Access and verification |
| --- | --- | --- | --- |
| [NYISO](https://www.nyiso.com/energy-market-operational-data) | Five-minute real-time and hourly day-ahead zonal LBMP for 11 internal zones | [Real-time zonal prices](https://oasis.nyiso.com/RT_ASP) in USD/MWh for 10-minute spinning, 10-minute non-synchronous and 30-minute operating reserve | Checked the public daily CSVs for all 11 zones. No reserve quantities in this view. |
| [CAISO OASIS](https://oasis.caiso.com/) | Five-minute real-time and hourly day-ahead LMP at NP15, SP15 and ZP26 | Signed 15-minute real-time spinning and non-spinning results in MW for `AS_CAISO` | Checked all three public ZIP reports. Negative results are possible. These values cannot establish available capacity or a reliability margin. |
| [ISO New England](https://www.iso-ne.com/isoexpress/web/reports/pricing) | Internal Hub and eight load zones. Preliminary five-minute LMP from completed four-hour blocks and hourly day-ahead LMP. | [Web Services](https://webservices.iso-ne.com/docs/v1.1/) can supply clearing prices and designated MW for 10-minute spinning, 10-minute non-spinning and 30-minute operating reserve by reserve zone. | Checked public archive prices. Current LMP and reserve requests are local account features tested with synthetic fixtures only. |
| [PJM Data Miner](https://dataminer2.pjm.com/) | Unverified five-minute real-time and hourly day-ahead LMP for 12 configured hub IDs | Preliminary dispatched quantity, requirement in MW and clearing price by area and product | Local account only. Verified all three reports against Data Miner, including matching prices at all 12 configured hubs. Hosted viewer returns an access notice. |

LMP means locational marginal price. NYISO calls it location-based marginal price (LBMP). Product durations such as 10 minutes describe the reserve service. The report interval can be different. Reserve areas can overlap. Do not sum areas or use these preliminary reports for settlements or dispatch.

## Public hosting

Hosted direct reports default to off. Set `GRID_PUBLIC_REPORTS` on the server to a comma-separated list without spaces only for reports you have permission to publish. For example, `caiso` enables only the California ISO OASIS results with source attribution. Review [California ISO terms](https://www.caiso.com/privacy-terms-of-use), including the API provisions. Preserve source notices. The [NYISO notice](https://www.nyiso.com/legal-notice) and [ISO-NE terms](https://www.iso-ne.com/legal-privacy) warrant separate review for public display and JSON delivery. The ISO-NE option only enables completed archive prices. PJM stays local even if listed. Its [API guide](https://www.pjm.com/-/media/DotCom/etools/data-miner-2/data-miner-2-api-guide.ashx) requires a redistribution license for Data Miner reports and derived data.

The operator list does not change the [hourly EIA series](NATIONAL.md). Use a server-side key, credit EIA, distinguish calculations from reported data and follow [EIA reuse guidance](https://www.eia.gov/about/copyrights_reuse.php) and [API terms](https://www.eia.gov/opendata/terms-of-service.php).

## Local account setup

Supply environment variables through the local server's secret manager or process environment before running `uv run --locked python server.py`. Restart after changing accounts. Keep this server on loopback. Anyone who can access it can read its normalized reports.

- For PJM, use an authorized [Data Miner API](https://www.pjm.com/-/media/DotCom/etools/data-miner-2/data-miner-2-api-guide.ashx) subscription in `PJM_API_KEY`. The adapter requests `rt_unverified_fivemin_lmps`, `da_hrl_lmps` and `dispatched_reserves`.
- For ISO-NE, use the local command below or supply both `ISONE_API_USERNAME` and `ISONE_API_PASSWORD` to the server process. Without both variables, `server.py` uses completed archive blocks.
- The hosted handler ignores these variables. Credentials stay in request headers on the server. Never add them to client builds, URLs, screenshots or issue reports. The MIT license covers code. Confirm the operator's data terms and permission to redistribute before publishing reports. Follow [PJM website rules](https://www.pjm.com/markets-and-operations/etools/pjm-website).

### Checking ISO New England locally

After building the map, run `python isone_viewer.py` in a private terminal. Enter your [ISO Express](https://www.iso-ne.com/signup) email and password at the prompts. The password is hidden. Never pass it on the command line. Open the [local New England map](http://127.0.0.1:4197/?region=isone) and select a pricing location and a reserve area independently. Stop the server with Ctrl+C. After a rejected login, restart with corrected credentials.

The `account` mode indicates a configured login. Check the report results to verify access. A 401 pauses authenticated requests for the remainder of the session and clears private readings. If the price request fails authentication, the viewer skips the reserve request. The public day-ahead file remains available. A browser login alone cannot authenticate the local API client. If the registered email and password work in ISO Express but Web Services still rejects them, contact [ISO-NE support](https://www.iso-ne.com/about/contact/participant-support) with the endpoint, time and status code. Omit credentials and request headers.

Use `python isone_viewer.py --check-only` to print coverage and UTC interval ends without starting the server. Code 0 requires all nine pricing locations matched to their delivery hour and three clearing prices in each of the [four reserve zones](https://www.iso-ne.com/isoexpress/web/reports/pricing/-/tree/ancillary-five-minute-rzpd). Both five-minute reports must be at most 15 minutes old. Code 1 means incomplete, delayed or failed reports. Code 2 means missing credentials. Missing MW stays blank. A reported zero is shown.

The server requests [preliminary LMP](https://webservices.iso-ne.com/docs/v1.1/rest.fiveminutelmp.Type.current.all.html) and [preliminary reserve prices](https://webservices.iso-ne.com/docs/v1.1/rest.fiveminutereserveprice.Type.current.html) with type `prelim`. Day-ahead prices come from the public hourly file. The viewer shows completed intervals in Eastern time, refreshes every five minutes and flags failed or delayed reports. ISO Express access does not establish redistribution rights.

### Checking PJM locally

A PJM Tools login alone does not establish API access. Follow the [Data Miner API guide, page 5](https://www.pjm.com/-/media/DotCom/etools/data-miner-2/data-miner-2-api-guide.pdf#page=5). Member users can request Data Miner API in Account Manager. Non-members who can make the required internal-use commitment should send it with their user ID and registered email to the address given in the guide. Wait for PJM's provisioning confirmation. Do not publish reports or derivatives under non-member access.

Sign in to the [PJM API Portal](https://apiportal.pjm.com/) and confirm an active Data Miner subscription in your profile. A PJM account password and an API subscription key serve different purposes. Use only the subscription key in the local viewer.

Run `python pjm_viewer.py --check-only` to test all three Data Miner reports. The command reads `PJM_API_KEY` or prompts without echo in a private terminal. Never pass a key as a command argument. The summary contains row counts, UTC interval ends and the number of price hubs shared by both reports. Exit status 0 requires all three reports, a shared hub for the delivery hour and real-time prices and dispatch no more than 15 minutes old. Status 1 indicates incomplete, delayed or failed results. Status 2 indicates no usable key was supplied. A successful check does not establish full hub coverage or redistribution rights.

After building the local viewer, run `python pjm_viewer.py --port 4193` to check and launch together. Open [PJM reports](http://127.0.0.1:4193/?region=pjm). The viewer reuses the check's in-memory snapshot for four minutes. Each new process makes up to three calls. Avoid repeated launches and concurrent processes under one subscription.

- The local panel shows [preliminary five-minute dispatch](https://dataminer2.pjm.com/feed/dispatched_reserves/definition) rather than the separate daily verified report. The optional `shortagePricing` flag comes directly from PJM. A missing flag leaves the pricing status unknown. The panel keeps the RTO and subzones separate.
- For 401, check your subscription key. For 403, verify the API subscription and report entitlement with PJM. For 429, wait for the rate limit to clear.
- Missing delivery intervals or unexpected formats require a separate report check. Compare the displayed times with the operator's latest interval. Rejected access clears earlier values for that report. A temporary outage can retain a clearly marked last reading.

## Reading and testing the API

`GET /api/direct/{market}` accepts the four lower-case region IDs above. The response includes `market`, `access`, `checked` and three independent reports called `rt`, `da` and `reserves`. Each has an interval `end`, `values` and an `error` flag. Timestamps are UTC epoch milliseconds. Prices are keyed by location. Reserve rows carry `area`, `product`, `mw`, `price` and `required`. Missing fields are null. Zero is a reading.

- Compare the same location and delivery hour. For example, a five-minute interval ending at 10:00 pairs with the day-ahead hour ending at 10:00. An interval ending at 10:05 pairs with 11:00. Ambiguous Eastern timestamps without an offset leave a gap. The NYISO reader excludes future commitment intervals. The CAISO reader uses the total LMP and `AS_MW` only, excluding component rows.
- EIA hourly demand and forecasts load independently. The latest operator reports disappear during hourly replay. The national view continues to compare the same EIA hour across markets.
- The browser polls every five minutes. Each process caches for four minutes, or 15 minutes for archives. A failed refresh can retain readings up to 24 hours with a warning. Real-time readings older than 15 minutes are flagged, with 30 minutes allowed for CAISO reserves. OASIS requests are spaced within each process, so the first CAISO load can take more than ten seconds. Before deploying at scale, coordinate requests across instances and review redistribution rights.
- Run `uv run --locked pytest -q tests/test_direct.py` and `npm test`. Use fabricated fixtures. To validate an account, compare a completed interval and a matching day-ahead hour against that operator's own display. Check product names, MW, prices, scope, time zone and publication delay. Report discrepancies without attaching private reports or credentials.
