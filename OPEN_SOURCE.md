# Pulsix Grid contributor roadmap

## A workflow worth building

A facilities engineer should be able to load their building shape and an interval export, see when demand peaked, and compare it with regional conditions for the same period. A municipal energy team could use the same workflow across a portfolio. A researcher should be able to reproduce a result from the source versions, interval conventions and quality flags.

The first useful contribution would be a local CSV or Green Button importer with an explicit meter-to-site mapping. Include a preview of units, dates, daylight saving changes, estimates and gaps before drawing a chart. Keep identifiers local. Add historical ERCOT intervals before offering coincident cost or peak analysis. The current price replay covers the available dashboard day only. A past building day and today's market prices can differ by many days.

## Try the complete interaction

Follow the build and data preparation steps in the README. Launch with `python server.py --demo`. Select a numbered site or search for Demo Campus, Demo Office or Demo Home. Switch meters, inspect the 15-minute trace and choose another date. Fixtures deliberately include estimated readings, overlapping map pins and old dates. The ordinary public server has no meter provider installed. Its data and packaging checks should run without cloud credentials.

## Provider contract v1

An extension can call `server.serve(port, meter_view, site_count)` from a separate launcher. The function receives the client socket address and local port. Each request must be authenticated and authorized by the extension. Loopback, request headers and CORS alone do not authenticate a viewer. The response is private. Never serve the development stack on a public interface.

A provider returns a list of sites. See [demo.py](demo.py) for executable examples and [web/meter.ts](web/meter.ts) for validation and calculations.

- Each document has a `site` matching the local scene schema and a `meter` object. Use an opaque stable site key. Omit simulated replay lanes. The server wraps the list in `{"version":1,"sites":[...]}`.
- Supply a scope, source label, geometry note, initial zoom and up to 31 complete days, newest first. Use ISO local dates, the UTC epoch in milliseconds corresponding to local midnight, and an ordered list of channels. Keep channel order and measurement boundaries fixed across days. Supply import kWh for each elapsed quarter-hour, plus zero-based estimated slot indexes. Central time days contain 92, 96 or 100 slots. Exclude gaps instead of filling them with zero.
- Aggregate only disjoint meters with aligned start times. The peak is four times the largest sum of quarter-hour energy across the selected meters. Each estimate is marked once per affected interval. A delayed flag means the latest day predates yesterday in Central time. Asterisked totals include estimates.
- Check current tenant, ownership epoch, permissions, revocation and deletion on each delivery. Return only the allowed sites. The browser rechecks every five minutes and drops failed responses. Do not include customer numbers, authentication material, contacts, device records, model files, billing records or raw addresses. The user can still see private coordinates in this view. Close private views before screen sharing.

## Priorities

1. Improve keyboard and screen reader support for energy charts. Make delayed and estimated readings unambiguous in every theme.
2. Add a small, tested interval import adapter and a coverage report. Keep CI independent of live services. Add a network-denied map fixture for browser tests.
3. For national use, first implement a second region with a different time zone. Extract the market clock, interval conventions, product names and zones from the Texas code. Serve tiled geometry at scale and stream only the visible extent. Keep physical infrastructure, market boundaries and utility-confirmed connectivity as distinct layers.
4. Keep OpenUSD stages and EnergyPlus files beside the owner's adapter. Compose geometry with the viewer through a local projection. Keep simulated scenarios and meter evidence separately labeled. Validate meter coverage before calibrating a model or making savings claims. Any building control or market transactions belong in a separate authorized service.
