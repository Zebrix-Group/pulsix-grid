# Texas grid forecast

Open **Layers → Grid forecast** in Live mode. Move the hour slider or use the arrow keys. Select **Peak demand** or **Largest net rise** to jump to an hour of interest. Choose a point on the map or use **Inspect a location** for local conditions. Closing the forecast removes its points. Replay suspends the forecast. Live measurements, alert polygons and prices always keep their own clocks.

## Energy outlook

The viewer uses published ERCOT forecasts as the first baseline. The seven NWS point forecasts provide local context and drive the experimental storm indicator. They do not rescale ERCOT's system-wide MW estimates.

| Signal | Input and interpretation |
| --- | --- |
| Demand | [ERCOT supply and demand](https://www.ercot.com/gridmktinfo/dashboards/supplyanddemand) forecast rows on the hour today and hourly forecasted demand thereafter. Actual readings are excluded. |
| Wind and solar | [ERCOT combined wind and solar](https://www.ercot.com/gridmktinfo/dashboards/combinedwindandsolar) short-term wind and photovoltaic power forecasts (STWPF and STPPF). These represent generation potential. Actual dispatch can differ because of curtailment and other limits. |
| Net load | Pulsix subtracts both hourly generation forecasts from the demand value at the same hour end. This approximation mixes a demand snapshot today with hourly renewable forecasts. Storage, interchange and other resources are outside this calculation. |
| Largest net rise | The largest positive change in estimated net load across consecutive one-hour intervals with complete values. A rapid rise can indicate a need for more supply or flexible demand. |

The first hour may be in progress. Join by UTC epoch and display Central time with the zone abbreviation, including both fall-back hours. Missing values break chart lines and prevent a net load or ramp calculation. Zero solar generation is valid. Peak and ramp shortcuts consider available hours only. The chart uses one linear MW scale from zero to the highest available value.

## Storm outage risk

This is a **weather exposure screen**. It has no calibration against outages, damage or customer interruptions. Use [official NWS warnings](https://www.weather.gov/) for safety decisions.

The [NWS grid API](https://www.weather.gov/documentation/services-web-api) supplies seven fixed forecast points. Sample the valid interval covering the midpoint of each hour. Some intervals span several hours. Temperature relative to 65°F gives a simple heating or cooling reference. Cloud fraction is distinct from measured irradiance. Local wind speed is distinct from wind at turbine hub height.

| Marker | Experimental Pulsix rule, evaluated in order |
| --- | --- |
| Gray · Unrated | Either gust or thunder probability is missing |
| Red · High | Gust at least 58 mph, or gust at least 40 mph alongside at least 50% thunder probability |
| Amber · Elevated | Gust at least 40 mph or thunder probability at least 30% |
| Green · Lower | Both inputs present and below those thresholds |

Thresholds are product assumptions applied before display rounding. Thunder probability describes weather only. The count of mapped substations within approximately 10 miles uses a local distance approximation and OpenStreetMap features. It does not establish service territory, connectivity or which assets will be affected. These samples leave most of Texas unscreened and omit other hazards such as ice, flooding and wildfire.

## Implementation and validation

- Both servers expose the same fixed GET route `api/weather/forecast` relative to the viewer. The viewer requests it only when enabled. A process caches the response for 15 minutes and retries total failure after two minutes. A spare hour allows the clock to roll forward during the cache window. Add shared caching before large deployments.
- Forecast age limits are one hour for demand, three hours for renewables and 18 hours for NWS points. The viewer drops responses checked more than 30 minutes ago. One provider failure leaves the other sources usable.
- Run `npm test` and `uv run --locked --group build pytest -q` for offline fixtures. The public package includes the adapter and excludes saved forecasts and private data. Provider terms still apply, including [ERCOT terms of use](https://www.ercot.com/help/terms) and the [NWS disclaimer](https://www.weather.gov/disclaimer).
- For the [forecasting benchmark](https://github.com/Zebrix-Group/pulsix-grid/issues/13), preserve forecast vintages and compare against later observations by lead time. Use time-ordered splits and report coverage alongside error. Before offering outage probabilities, validate with licensed outage histories and hold out entire storms. No predictive accuracy is claimed here.
