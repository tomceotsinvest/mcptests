# Cobham & Stoke d'Abernon → Wimbledon: Class 455 driving simulator

A first-person 3D driving simulator (Three.js) for the stopping service on the New Guildford Line, run towards London Waterloo with an 8-car South Western Railway Class 455. It covers **Cobham & Stoke d'Abernon → Oxshott → Claygate → Hinchley Wood → Surbiton → Berrylands → New Malden → Raynes Park → Wimbledon**, about 18.9 km between the first and last stop markers.

The track alignment, gradients, platforms, bridges, roads, buildings, woods and land use come from real map and terrain data (see *Data sources*). It is a faithful model built from open data, not an exact replica. *Approximations* lists what is estimated or invented.

## Run

The project uses only static files, so any local web server works:

```bash
cd mcptests/surrey-sim && python3 -m http.server 8123
```

Then open http://127.0.0.1:8123. Pick where to start (**From**) and where to finish (**To**), then click **Take the train**. You can start at any station and finish at any later one. Three.js r170 is vendored in `vendor/three` (MIT licence), so the game needs no build step and no network access. The route takes several seconds to build when the page loads (about 11 s in headless tests).

## Controls

| Key | Action |
|---|---|
| W / ↑ | Power notch up (0–4) |
| S / ↓ | Power notch down |
| E / → | Brake step up (1, 2, 3, then emergency) |
| Q / ← | Brake step down (release) |
| Space | Emergency brake |
| Z | Acknowledge the AWS warning horn (within about 2.7 s) |
| H | Horn (Shift+H for the low tone) |
| X (hold) | Set back slowly, if you overrun a stop marker |
| 1 / 2 / 3 / 4 | Cab view, saloon view, outside (drag to orbit, wheel to zoom), lineside camera |
| Mouse drag | Look around in the cab and saloon views |
| N, or click the minimap | Open or close the full route map. The round minimap in the bottom-left follows the train. |
| Tab | Show or hide the HUD |
| M | Mute |
| R | Restart once the run is over |

## How a stop works

1. Stop with the cab at the **8-car stop board**. The HUD shows the distance to the stop marker. Keep a brake step applied.
2. Once the whole train is in the platform and stopped, the guard opens the doors on the platform side. Passengers alight and board.
3. When boarding is done and departure time is near, the guard closes the doors. Two bells mean "right away". Taking power before the bell counts as a wrong start, and the emergency brake is applied.
4. Release the brake, take power and keep to the speed limit. The current limit shows on the speedometer and in the HUD, and the next lower limit is shown ahead of time.

### Safety systems (simplified)

- **AWS:** a bell sounds at each green signal's magnet. A horn sounds 600 m before each drop in the speed limit. If you don't press **Z** in time, the emergency brake applies.
- **Overspeed:** going more than 8 mph over the limit, or more than 3 mph over for 6 s, applies the emergency brake and costs safety points.

## Scoring

At Wimbledon you get a score card, and **R** restarts the run:

- **Stopping accuracy:** distance from each stop marker.
- **Punctuality:** arrival against the estimated timetable. Being within 15 s either way costs nothing, and points drop off beyond that, early or late.
- **Comfort:** harsh acceleration or braking, taking curves too fast, a jolting stop and emergency brake applications all cost points.
- **Safety:** overspeed interventions, emergency brakes, missed AWS acknowledgements and wrong starts.

## What is modelled

- **Track:** the up New Guildford Line taken from OpenStreetMap, from Cobham to the junction with the South Western Main Line near Surbiton, then the up line of the main line through Surbiton to Wimbledon. The other OSM tracks in the area (the down line, the main-line tracks, sidings and crossovers) are also laid, and the conductor rail is on our line.
- **Vertical profile:** follows the EU-DEM terrain. Embankments and cuttings are solved so that road bridges, underbridges and the dive-under at the junction clear each other. Gradients are capped at 1.35%. Earthworks are cut into the terrain.
- **Structures:** brick and concrete overbridges, underbridges (including the roads over the line at Wimbledon station), footbridges at stations, and the Littleheath Lane level crossing. The crossing's barriers come down as the train approaches, with lights and an alarm.
- **Stations:** platforms come from the OSM platform outlines. Each has a canopy (the long Surbiton canopy included), shelters, lamps, running-in boards, benches and a passenger information screen.
- **Surroundings:** about 18,800 buildings from OSM footprints. Where an OSM footprint spans the railway (Surbiton station's outline crosses all four tracks), the track corridor is cut out and the parts either side are kept. Small houses get pitched roofs. Woods, heath, hedges, tree rows, land use and roads are drawn with their approximate width.
- **Train:** two coupled 4-car Class 455/8 units (8 cars) in South Western Railway livery:
  - red body with individual windows, yellow doors and a grey roof;
  - blue upper cab front and roof dome, a black gangway surround and a yellow lower panel;
  - LED destination displays reading "Waterloo" and "Via Cobham", lamp clusters and unit numbers.

  It has sliding doors, saloons with 2+2 seating, and passengers who board and alight. The bogies follow the track.

## Approximations and invented parts

- **Timetable:** estimated, not real. The service leaves Cobham at 10:42, and each leg's time comes from an idealised run plus a margin.
- **Speed limits:** come from OSM `maxspeed` tags where they exist. Beyond Surbiton they are the tagged 80, 60, 30 and 40 mph. The up New Guildford Line has no tags in OSM, so the down line's 70 mph is used. A 30 mph limit through the junction near Surbiton, and lower limits on tight curves, were inferred from geometry. The train itself is capped at 75 mph.
- **Signalling:** every signal shows green, and the AWS behaviour and overspeed intervention are simplified. TPWS is only a lamp on the desk.
- **Train:** the SWR livery and cab front are drawn from photos and are approximate. The unit numbers are illustrative, and the cab layout and controls (a fictional power and brake controller) are simplified.
- **Platform lengths:** where OSM draws our platform shorter than an 8-car train needs (Oxshott, Claygate, Berrylands), it is lengthened at the country end.
- **Calling pattern:** the service calls at every station to Wimbledon.
- **Buildings:** OSM gives no height for most buildings. Heights come from the building type, or are estimated from level counts.
- **Trees:** placed procedurally inside OSM woods and gardens, not surveyed individually.
- **Terrain:** EU-DEM has 25 m resolution, so small banks and dips are smoothed out.
- **Section length:** the run ends at Wimbledon. Wimbledon to London Waterloo is not built yet.

## Performance

The game targets an Apple-silicon laptop (for example an M2 MacBook). Here is how it keeps the load down:

- Trees are instanced with two levels of detail in 150 m chunks.
- The sun's shadow map covers only about 150 m around the camera.
- Track, roads, static structures, lineside equipment, stations and each train car are merged into one mesh per material (per map tile for things spread along the route).
- Seated passengers don't cast shadows.

In headless tests a typical frame was about 1.3–1.9k draw calls and 2–3M triangles, rising to about 2.7k draw calls for a wide aerial view over Wimbledon. The game also lowers its rendering resolution automatically if frames take longer than about 21 ms, and raises it again when there is headroom. Adding `?pr=1` to the URL fixes the pixel ratio instead.

Frame rate on a real M2 has **not** been measured: all testing here was headless (software WebGL).

## Testing done

- A scripted autopilot drives the whole route in a headless browser: eight legs to Wimbledon, every stop within about 4 m of the marker, ahead of time. Comfort and safety were 100, the total score was 88, and no page errors occurred. It also checks door opening and closing, the guard's bells, passenger boarding and alighting, and AWS acknowledgement.
- Screenshots were checked from the cab, saloon, outside and lineside cameras at several points on the route.

## Data sources and licences

- **Map data:** © OpenStreetMap contributors, available under the Open Database Licence (ODbL), https://www.openstreetmap.org/copyright. `data/route.json` is a derived database and is under the ODbL too.
- **Terrain:** EU-DEM v1.1 (Copernicus Land Monitoring Service, © European Union), fetched through the OpenTopoData API.
- **Three.js:** MIT licence.

## Rebuilding the route data

The scripts in `tools/` regenerate `data/route.json`. Run them from a working folder that has an `osm/` subfolder:

```bash
mkdir -p osm/tiles && python3 tools/fetch_osm.py osm/tiles
```

```bash
python3 tools/osm_load.py osm/tiles osm/all.pkl
```

```bash
python3 tools/route_extract.py && python3 tools/route_build.py && python3 tools/elev.py && python3 tools/finalize.py && python3 tools/profile.py
```

The steps are:

1. `fetch_osm.py` downloads about 69 OSM map tiles along the line.
2. `osm_load.py` parses them.
3. `route_extract.py` routes along the up line to Wimbledon (or a station named as its argument), honouring `railway:preferred_direction`.
4. `route_build.py` collects tracks, roads, buildings, land use and platforms in local metres.
5. `elev.py` samples the terrain.
6. `finalize.py` writes `route.json`.
7. `profile.py` solves the rail height profile and the speed limits.

The downloads use the public OSM and OpenTopoData APIs, so keep within their usage policies. The scripts pause between requests.

## Project layout

```
index.html            HUD, start and results panels
src/main.js           start-up, input, cameras, main loop
src/route.js          route data, path sampling, terrain height, speed profile
src/terrain.js        terrain mesh, earthworks, land-use texture, roads, road/rail crossings
src/track.js          track, bridges, structures, level crossing, signals and lineside
src/stations.js       platforms and station furniture
src/scenery.js        buildings and trees
src/sky.js            sky, sun, shadows
src/train.js          Class 455 cars
src/cab.js            driving cab and instruments
src/sim.js            train physics, guard, AWS, timetable, scoring
src/passengers.js     passengers
src/audio.js          procedural sound
src/merge.js          static-mesh merging for draw-call reduction
data/route.json       route database (ODbL)
tools/*.py            data pipeline
vendor/three          Three.js r170
```
