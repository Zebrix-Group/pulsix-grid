# Southwest Power Pool

[Open the hosted map](https://pulsixenergy.ai/grid/map/?region=spp).

Follow the [source setup](README.md#run-from-source). For a local SPP-only build, prepare the geography with `uv run --locked --group build python prepare.py --region spp`, build the viewer and start the local server. Open [SPP](http://127.0.0.1:4178/?region=spp) or [try the synthetic twins](http://127.0.0.1:4178/?region=spp&demo=1). Switching regions clears imported scenes, replay and overlays.

## Read the map

The [region profile](spp.json) covers the 17 states in [FERC’s overview](https://www.ferc.gov/introductory-guide-participation-southwest-power-pool-processes), including [SPP’s western expansion](https://www.spp.org/news-list/spp-and-member-utilities-successfully-complete-historic-western-expansion/). State boundaries give geographic context. Transmission segments and substation centers from [OpenStreetMap](https://www.openstreetmap.org/copyright) include neighboring systems. Line color reflects the highest mapped voltage. Ownership, live line flows, outages and building connections cannot be inferred from this view.

The builder deduplicates OSM objects by type and ID and reuses state downloads across MISO and SPP. Rerun an interrupted build to resume. Use regional extracts for scheduled builds. The [EIA-860M](https://www.eia.gov/electricity/data/eia860m/) inventory groups operating nameplate MW by plant ID for SWPP and SWPW. Newly participating western plants may still carry other codes. The initial inventory matched SWPP only. The extracted data and generated package stay in the ignored cache.

## Compare the reports

| Metric | Source and interpretation |
| --- | --- |
| Demand | [Short-term load vs actual](https://portal.spp.org/pages/stlf-vs-actual), Actual column |
| Wind, solar and storage | [Generation mix](https://portal.spp.org/pages/generation-mix-historical), market plus self-scheduled MW. Negative storage indicates charging. The five-minute start is converted to an interval end. |
| Cleared reserves | [Operating reserves](https://portal.spp.org/pages/operating-reserves), spinning plus supplemental cleared MW. Only the two balancing area rows count. This measures awards and differs from a reserve margin. |
| North, South and West | [Five-minute RT](https://portal.spp.org/pages/rtbm-lmp-by-location) and [hourly DA](https://portal.spp.org/pages/da-lmp-by-settlement-location) settlement location prices for SPPNORTH_HUB, SPPSOUTH_HUB and SWPW_HUB. Omaha, Oklahoma City and Denver are schematic anchors. |
| Next 24 hours | [Midterm demand](https://portal.spp.org/pages/mtlf-vs-actual) and [resource forecasts](https://portal.spp.org/pages/midterm-resource-forecast). The dashboard reports retrieval time and uses the previous file when publication lags. |

The adapter joins SPP and SWPW by UTC timestamp and displays Central time. A missing area leaves a gap. Zero and negative readings remain visible. Replay starts with up to four price intervals, two reserve intervals and the available load and generation history. It accumulates up to 24 hours in each server process. Exact observation times are required. An inactive or restarted instance can have gaps.

[Weather](WEATHER.md) samples 32 airports and 17 USCRN sites. Alerts cover all 17 states. The [forecast](FORECAST.md) includes 17 NWS locations, net load, ramps and experimental storm exposure. Coverage depends on source availability. Exposure is a screening indicator, not a prediction of an outage at a specific asset.

## Contributing and hosting

The five demo channels across three fictional buildings are independent of market replay. Local imports stay in the browser. No private meter route is included in the hosted handler. The adapter accepts no user-supplied URLs. It shares snapshots for 90 seconds per process and caches the day-ahead report by operating date.

Before scaling, centralize report downloads across instances, review [SPP Marketplace](https://portal.spp.org/) redistribution terms and validate expanded balancing authority coverage. The MIT code license does not relicense upstream data. OSM attribution and ODbL terms apply.
