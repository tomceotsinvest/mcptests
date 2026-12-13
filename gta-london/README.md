# GTA LONDON

A top-down 2D open-world browser game set in a condensed, geographically faithful London. Pure JavaScript + Canvas, no build step, no assets.

## Run

```bash
cd gta-london
python3 -m http.server 8000
# open http://localhost:8000
```

## Controls
WASD/arrows move/steer · Shift run · E interact (doors, stations, gates, taxis, buses, piers, bikes) · F enter/exit vehicle · G or click punch · Space handbrake · H horn · M map · T transport map & journey planner · Tab phone · Q siren (emergency vehicles) · Wheel zoom · Esc pause

## Stations and trains
Press **E** at a station entrance to walk in. Underground: ticket hall → gate line (tap in) → escalators →
platforms (deep-level tiled tubes, sub-surface brick with footbridges, Jubilee/Elizabeth platform screen doors).
National Rail termini (Waterloo, Victoria, King's Cross, Liverpool Street, Charing Cross, Cannon Street,
London Bridge, Euston, Fenchurch Street, St Pancras) have a concourse, departure boards, shops, gates and
terminal platforms with buffer stops. Board at a train door; inside, the car layout follows the rolling stock
(1972/1973/1992/1995/1996/2009/S7/S8 and the main-line classes), with the tunnel, platform or real city outside.

## Layout
`js/data.js` data tables (lines, rolling stock, platform types) · `geo.js` geometry · `roads.js` road graph + A* ·
`world.js` raster/elevation/buildings/collision · `render.js` chunk renderer · `landmarks.js` perspective structures ·
`sprites.js` art · `entities.js` vehicles, peds, police · `scenes.js` interiors · `transit.js`/`transit2.js` trains,
buses, taxis, river bus · `stations.js` walkable stations, platforms, train interiors · `ui.js` HUD/maps ·
`phone.js` smartphone · `audio.js` WebAudio · `missions.js` jobs · `game.js` loop/render/save.

Debug: **`** (backquote) toggles the traffic/pedestrian AI overlay (lanes, intents, states, blockers).
`docs/acceptance/` holds the reference screenshots (street, junction, Waterloo, viaduct, platforms, interiors, map).

## Map data & world generation

The world is built from **OpenStreetMap** data — © OpenStreetMap contributors, available under the
[Open Database License (ODbL 1.0)](https://www.openstreetmap.org/copyright).

One scale everywhere: **8 world px = 1 m** (bbox 51.4915–51.5370 N, 0.1610–0.0715 W). Station interiors use 16 px/m.

`tools/build_world.py` turns Overpass extracts (`roads.json rail.json nature.json blds.json pois.json thames.json`)
into `js/osm.js`: OSM road centrelines (carriageway and pavement widths from lanes/class), real building
footprints with heights/roof shapes, pedestrian squares, parks, water, the Thames, individual rail tracks with
level (ground/viaduct/cutting/tunnel), platforms and station entrances. Lines and stations come from a single
source, `tools/network.json` (TfL/National Rail station order), and each line is routed along real OSM track.

```bash
python3 tools/build_world.py <osm_dir> js/osm.js     # needs numpy and scipy
```

`G.validateWorld()` (browser console) runs automated geometry checks: buildings vs roads/rail/water/parks,
landmarks vs roads, road-graph connectivity, dead ends, and station-to-line alignment.
