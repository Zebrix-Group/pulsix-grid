# Weather overlays and solar exposure

## Lower 48

In **National**, open **Weather** for the latest temperature, wind speed, solar irradiance and NWS storm alerts. On small screens open **Layers** or **Solar & layers** first. The national view uses UTC. It samples the freshest eligible U.S. METAR in each 1° cell from the [AWC station cache](https://aviationweather.gov/data/api/). Solar readings come from 28 selected USCRN stations and can lag by hours. The alert request covers the contiguous states and DC. All three products are independent of the demand and radar clocks. The regional Weather panels link to radar with their market selected. Market filters affect plants and demand. Weather remains visible across the Lower 48.

## Radar and solar

The [storm impact outlook](IMPACT.md) estimates hypothetical lost MW, energy and replacement ramps, with a separate price watch and reproducible evaluation instructions.

Switch between **Solar exposure** for the watch list and **All plants** for the full generation fleet beneath the same radar loop. The inventory follows the selected markets in both modes.

**National → Radar** loads up to 13 five-minute scans and keeps the last hour moving forward. Press Play, drag the slider, or select Latest. Gaps skip unavailable scans. The map follows the selected scan. The sidebar stays on the latest scan. Selecting a listed site returns to Latest and zooms in.

- **Pink** marks solar sites under a radar return of at least 35 dBZ in the site's cell. **Gold** marks possible arrivals through 30 minutes after the latest scan. Dashed lines connect the source cells to those sites. Times are rounded up to five-minute windows in UTC. Elapsed windows drop out. The outlook is hidden during replay and suppressed when the latest scan is older than 15 minutes or usable motion is missing.
- The site inventory sums only solar generators on the EIA-860M Operating sheet. Hybrid sites retain their full nameplate separately. **Daylight exposure only** requires approximate solar elevation above 5° at the scan or projected crossing. A radar return can indicate precipitation, hail, snow or clutter. Clouds can reduce production without a strong return. Missing data can conceal a storm. Capacity is neither measured output nor lost MW. Confirming a shutdown would require time-aligned site telemetry and independent evidence of its cause.
- [Iowa Environmental Mesonet at Iowa State University](https://mesonet.agron.iastate.edu/docs/nexrad_composites/) supplies N0R base reflectivity. See the [IEM usage statement](https://mesonet.agron.iastate.edu/disclaimer.php). Each 6000 × 2600 image has 0.01° pixels centered from 126°W, 50°N. Palette index 0 indicates missing data. Index 1 is −30 dBZ with 5 dBZ steps. The browser retains the peak in each 4 × 4 block and reprojects the raster for display. The first visible bin is 5 dBZ. The roughly 3–4 km cells can overstate exposure at individual sites.
- [Motion estimation](web/radar.ts) matches areas of at least 30 dBZ across scans 10–15 minutes apart in 30 × 30 cell tiles. The match needs at least eight current pixels, six overlapping pixels, 45% current coverage and a Dice score of at least 0.55. Ties favor shorter distances. Only nonzero translations up to 120 km/h move the stronger cores. This assumes constant velocity and intensity. Turning, growing or dissipating storms and missing observations can produce false positives and misses. This experiment has no validated forecast skill. Use [official NWS warnings](https://www.weather.gov/) for safety decisions.
- [Radar adapter](radar.py) accepts only five-minute Unix seconds between 1 and 80 minutes old at `api/weather/radar/{seconds}`. It validates the indexed PNG, strips unfiltered row headers and returns gzip-encoded row-major indices with a 4.2 MB compressed cap. The browser uses two workers for requests and retains pooled frames in memory. The service caches 16 scans per process. Enable shared HTTP caching before large-scale use. Rebuild the national inventory when upgrading.

## Regional maps

Open **Layers → Weather**. Choose temperature, wind speed or solar irradiance, then enable storm alerts independently. Each colored circle represents one reporting station. Use the legend to compare values, then click a circle or use the station menu for the exact reading and time. The weather controls fetch data only when enabled.

## Sources and coverage

| Layer | Source | Time and units |
| --- | --- | --- |
| Temperature | [NOAA Aviation Weather Center METAR](https://aviationweather.gov/data/api/) | Airport observation time. Convert °C to °F with × 1.8 + 32. |
| Wind speed | [NOAA Aviation Weather Center METAR](https://aviationweather.gov/data/api/) | Reported wind speed in knots × 1.150779448 for mph. Excludes gusts. |
| Solar irradiance | [NOAA NCEI U.S. Climate Reference Network](https://www.ncei.noaa.gov/access/crn/products.html), Diamond et al. (2013) | [Five-minute global solar radiation](https://www.ncei.noaa.gov/pub/data/uscrn/products/subhourly01/README.txt) in W/m², timestamped at the end of the interval. Only quality flag 0 and nonnegative values are accepted. |
| Storm alerts | [National Weather Service active alerts](https://www.weather.gov/documentation/services-web-alerts) | Issue and expiry times of active storm-related products. Polygons are affected areas supplied by NWS. |

The fixed roster in [weather.py](weather.py) requests 27 airports and eight Texas USCRN sites. The displayed count includes only sites with an eligible result for that field and time. Weather observations are measurements at specific locations. No interpolation, wind turbine output, solar plant generation or forecast is implied. Never assign a station to a building solely by proximity.

The NWS layer selects actual storm, tornado, hurricane, flood, wind, winter and related event names using the documented expression in [weather.py](weather.py). It omits cancellations and expired products. Alerts without a usable polygon are listed by area. A watch or warning boundary is not an observed storm track, radar image or local measurement. This viewer is for exploration. Consult [official NWS warnings](https://www.weather.gov/) for safety decisions.

## Clock and failure behavior

Times are stored in UTC and shown in America/Chicago, including for far-west Texas. On **Live**, airport data older than 90 minutes and solar data older than three hours are flagged delayed. Airport readings older than three hours and irradiance older than six hours are hidden. Solar file publication can trail measurement by several hours. A genuine zero remains zero.

In **Replay**, select the latest valid reading at or before the ERCOT interval end. The lookback limit is 90 minutes for METAR and 15 minutes for solar. Solar readings more than 10 minutes behind the replay clock are marked delayed. The available history depends on the provider response. For example, if temperatures at 14:05 and 14:35 are 80 and 84 °F, the 14:30 view shows 80 °F. Current alerts are suppressed throughout replay.

The viewer distinguishes missing feeds from an empty successful alert result. It never carries forward a failed alert request as current. A check older than five minutes is unavailable. Alerts are reevaluated on a 15-second UI clock and removed at the next check after their end or expiry. The viewer can retain dated station readings during a temporary failure, with a delayed label and the same age limits.

## Contributing and operating the preview

- The local and hosted services share three observation and alert routes plus the [forecast route](FORECAST.md) under `/api/weather/`. They accept no caller-supplied source URLs or station locations. The hosted path starts with `/grid/map/`.
- `stations` uses small, staggered airport batches over the previous 26 hours and a five-minute cache. AWC limits response size, so coverage can be partial. `solar` reads bounded byte ranges from the annual station files, including the previous year during rollover, with a 30-minute cache. `storms` checks the [NWS alerts API](https://www.weather.gov/documentation/services-web-alerts) every two minutes while enabled.
- The server cache is per process or warm Lambda instance. Use a shared upstream cache and monitor provider limits before scaling to many simultaneous cold starts. The hosted responses permit 30 seconds of HTTP caching.
- The [weather adapter](web/weather.ts) supplies the existing SDK renderer with measured point layers and alert polygons. Keep time alignment and missingness tests offline. Run `npm test` and `uv run --locked --group build pytest -q`. See [browser model tests](tests/weather.test.mjs) and [provider tests](tests/test_weather.py).
- Preserve attribution when redistributing NOAA data. Read the [NWS disclaimer](https://www.weather.gov/disclaimer), [alert redistribution guidance](https://www.weather.gov/documentation/services-web-alerts) and [NCEI data citation guidance](https://www.ncei.noaa.gov/access/crn/products.html). The map is a Pulsix visualization of public data. It has no government endorsement. The repository MIT license covers the code and does not replace provider terms.
