# Explore grid relationships

Prepare the map and utility directory using [Run from source](README.md#run-from-source).
Open **Layers → Utilities**, select Austin Energy and expand **Relationships**.
Choose Decker Creek, then select the reported system owner to get back to the utility.
The national map supports utility and plant navigation. Regional maps also show
substations, lines and loaded building twins. Try Gilleland Creek Substation in Texas.

## Trace upstream candidates

Choose **Trace address** on a regional or national map, select a Census match
or drop a pin. Select **Trace upstream grid** in a loaded twin's details to
use its existing origin. The numbered markers follow the site, station and
possible generation site. Choose another station or branch to compare paths.

The address form sends a single explicit search through the viewer to the
[US Census Geocoder](https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html).
Results are approximate. The app keeps the selection in memory, excludes
addresses from navigation URLs and sets no-store on lookup responses. No
twin or pin is submitted to the geocoder. The public endpoint accepts JSON
POST requests from the map origin and limits each worker to 30 lookups per
minute. The origin check is a browser safeguard, not authentication.
Self-hosters should configure their own origin and gateway request limits.

The national map loads a regional inventory when available, with a selector
for states covered by several datasets. Elsewhere only national plant and
territory context is available. Coverage does not establish ISO membership.

- Up to five candidate substations within 25 km are ranked by distance.
  A dashed gap joins the site to a candidate station. No distribution feeder
  or service-point assignment is inferred.
- Search from line endpoints within 350 m of the station point. Traverse up
  to ten OSM spans at equal known nominal voltage with identical endpoint
  coordinates. Ignore crossings, cap the walk at 600 queued visits and skip
  previously visited spans. Mapped geometry can omit switchgear and circuits.
- Look for a plant within 1 km of a span end. Otherwise show nearby sites
  within 50 km separately. The EIA fuel mix describes reported positive
  generation in the candidate or nearest plant's balancing area. It cannot
  identify the electricity delivered to the site.
- Check active NWS polygons against the site, selected station, mapped spans
  and matched plant. Gaps are excluded. Reports over five minutes old are
  unavailable. Interruption averages describe overlapping utilities in 2025.
  Neither weather nor service outlines establish a current outage.

## Follow links in 3D

Switch on **3D** and open **Relationships**, then select **Fit links**. On the
globe or a regional scene, select a colored endpoint to explore the next asset.
Green arcs indicate a report or filing, blue dashes show territory overlaps and
gold dots indicate nearby assets. These are projected annotations. They do not
trace conductors or power flow. A utility anchor represents its loaded area,
reporting counties or reference community. Links without an anchor stay in
the list. The overlay draws up to 64 links at once. Use the list for the rest.
Turn off **3D links** to keep the underlying scene visible by itself.

## How to read the branches

- **Plant system reports** match the EIA plant ID to a state-specific utility profile.
  These 2025 reports describe the connected system. Plant ownership can differ.
  Only plants in the loaded inventory appear. Map-only mode excludes ambiguous IDs.
- **Infrastructure filings** use the map's curated source references, checking the
  asset type, mapped reference, exact name and voltage where specified. A line may
  have multiple mapped spans. Filings can describe joint or historical ownership.
  Missing evidence leaves the link absent.
- **Territory overlap** compares a loaded twin's origin with Texas service polygons,
  including holes, and retains overlapping results. Historical outlines carry an
  estimate label. An overlap cannot assign a meter or establish a delivery utility.
- **Nearby on the map** shows up to two assets of each other type within 25 km.
  Distances use a local planar approximation and the closest segment of a line.
  Proximity cannot identify a feeder, power flow or an electrical connection.

Building links are computed in memory from the twins already available to the viewer.
The relationship requests contain no building coordinates, identifiers or meter readings.
Removing a model or losing meter access removes its links when the viewer updates.
The map writes no relationships back to Neo4j.

## Optional local snapshot

The default viewer uses the public utility directory. A catalog operator with a trusted
local restore can instead export the active verified US release. This requires the
GridStage and GridRelease schema and the labeled records in [graph_export.py](graph_export.py).
Use a restore corresponding to the same prepared map and reporting year.
The exporter reads the local Neo4j database on loopback port 19768.
Keep the password file outside the checkout and restrict it to the operator.

```sh
uv run --no-project --python 3.13 --with neo4j graph_export.py \
  --password-file /path/to/operator-only-file --output .cache/graph.json
uv run --locked --no-dev python server.py --relationships .cache/graph.json
```

The exporter checks the release pointer twice in a read transaction and rejects
duplicates or dangling profile references. Its output contains only the release ID,
profile names and IDs, utility-wide tariff counts, profile program counts, plant IDs,
reported system owner IDs and voltages. Keep this file in the ignored cache.
Use a new filename for a later release and restart the viewer with that path.
The panel shows a short release ID. There is no automatic refresh or direct browser
connection to the database.

The optional loopback endpoint requires a same-origin request with a viewer header.
The hosted application uses the public directory and excludes the snapshot, exporter
and local endpoints. An unavailable configured snapshot surfaces an error. Start
without the flag to use map reports alone.
