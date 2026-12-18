# Busway — bus network simulator

A browser-based planner and simulator for bus networks on real OpenStreetMap streets, for any town or city.

## Run

```bash
npm install
npm run bus-sim
```

Or serve the folder with any static server, for example `python3 -m http.server -d bus-sim 8080`. It has no build step. It needs internet access for map tiles, routing and place search.

## What it does

- **Map:** MapLibre GL with OpenFreeMap vector tiles in light, dark and detailed styles, plus place search (Photon).
- **Stops:** click a road to place a stop. It snaps to the road centreline and takes the street name. Drag to move; rename or delete in the inspector.
- **Routes:** click stops in order. Clicking a road creates a stop there. Alt+click (or the *Waypoints* toggle) adds a waypoint that steers the path. Routes can be two-way (with an optional custom inbound path), circular or one-way. Paths come from Valhalla's **bus** profile, which respects one-way streets and access rules. OSRM is the fallback. Results are cached in the browser.
- **Buses:** each bus is simulated on its own and moves along the exact route geometry. A speed profile comes from road speeds and bend radius. Buses accelerate, brake, stop at traffic signals and junctions, queue behind each other and serve stops. Dwell time depends on how many passengers board and alight. Every third stop is a timing point. Delays, early running and bunching emerge from this.
- **Timetables:** set first and last departures and peak, daytime and evening frequencies for Mon–Fri, Saturday and Sunday, plus the layover. Fleet requirement is ⌈cycle ÷ headway⌉ for each period, with run times adjusted for that time of day. Trips are chained into vehicle duties.
- **Depots:** have capacity, maintenance bays and individual vehicles. Buses drive from the depot to their first terminus and back on real roads. Vehicle condition wears with distance; bays service vehicles overnight, and worn buses suffer defects.
- **Passengers:** see the demand model below. Passengers walk to stops, wait, board, transfer and alight. They give up after 40 minutes, and some are left behind when a bus is full.
- **Statistics:** passengers, waits, occupancy, on-time departures, profit per route, fleet utilisation and population coverage. Map overlays show demand, coverage gaps, frequency and crowding.
- **Modes:** *Sandbox* has unlimited money and supplies vehicles automatically. *Management* starts with £3M: you buy buses and depots, fares bring in revenue, and drivers, mileage, maintenance and depots cost money.
- **Saving:** save to the browser (it also autosaves every minute) or export and import a `.json` file. Undo and redo cover edits.

## Demand model (simulated)

Demand is **not** real ridership or census data. The app reads OpenStreetMap buildings, land use and points of interest from the vector tiles (zoom 14) and builds 200 m cells:

- residents from residential floor area;
- jobs from commercial, retail and industrial floor area;
- schools, colleges, hospitals, stations, shops and leisure from points of interest.

Trips come from typical trip rates and hourly profiles for each purpose: work, education, shopping, health, rail and leisure. A gravity model picks destinations. Each traveller then chooses bus, walking or another mode by comparing generalised journey costs from a journey planner over your network.

## Code layout

| File | Role |
|---|---|
| `js/state.js` | network data, undo, save/load |
| `js/routing.js` | Valhalla/OSRM client, cache, route geometry and speed profiles |
| `js/schedule.js` | timetables, traffic factors, fleet requirement, vehicle duties |
| `js/sim.js` | vehicles, passengers, statistics, finance |
| `js/demand.js` | land-use survey, trip generation, journey planner |
| `js/mvt.js` | vector-tile decoder |
| `js/map.js` | map layers, overlays, road snapping |
| `js/ui.js` | interface |

## Attribution

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Tiles by [OpenFreeMap](https://openfreemap.org) / OpenMapTiles. Routing by [Valhalla](https://valhalla.github.io/valhalla/) on the FOSSGIS server and [OSRM](https://project-osrm.org). Search by [Photon](https://photon.komoot.io).

These are shared community services, so the app throttles and caches requests. For heavy use, run your own instances.
