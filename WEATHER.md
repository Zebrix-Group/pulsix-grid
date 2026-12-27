# Weather overlays for Texas

Open **Layers → Weather**. Choose temperature, wind speed or solar irradiance, then enable storm alerts independently. Each colored circle represents one reporting station. Use the legend to compare values, then click a circle or use the station menu for the exact reading and time. The weather controls fetch data only when enabled.

## Sources and coverage

| Layer | Source | Time and units |
| --- | --- | --- |
| Temperature | [NOAA Aviation Weather Center METAR](https://aviationweather.gov/data/api/) | Airport observation time. Convert °C to °F with × 1.8 + 32. |
| Wind speed | [NOAA Aviation Weather Center METAR](https://aviationweather.gov/data/api/) | Reported wind speed in knots × 1.150779448 for mph. Excludes gusts. |
| Solar irradiance | [NOAA NCEI U.S. Climate Reference Network](https://www.ncei.noaa.gov/access/crn/products.html), Diamond et al. (2013) | [Five-minute global solar radiation](https://www.ncei.noaa.gov/pub/data/uscrn/products/subhourly01/README.txt) in W/m², timestamped at the end of the interval. Only quality flag 0 and nonnegative values are accepted. |
| Storm alerts | [National Weather Service active alerts for Texas](https://api.weather.gov/alerts/active?area=TX) | Issue and expiry times of active storm-related products. Polygons are affected areas supplied by NWS. |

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
