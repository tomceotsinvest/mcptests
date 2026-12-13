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

## Layout
`js/data.js` data tables · `geo.js` geometry · `roads.js` road graph + A* · `world.js` raster/buildings/collision · `render.js` chunk renderer · `landmarks.js`, `sprites.js` art · `entities.js` vehicles, peds, police · `scenes.js` interiors · `transit.js`/`transit2.js` trains, stations, buses, taxis, river bus · `ui.js` HUD/maps · `phone.js` smartphone · `audio.js` WebAudio · `missions.js` jobs · `game.js` loop/render/save.

## Map data & world generation

The world is built from **OpenStreetMap** data — © OpenStreetMap contributors, available under the
[Open Database License (ODbL 1.0)](https://www.openstreetmap.org/copyright).

`tools/build_map.py` turns Overpass extracts (roads, rail, Thames, parks, water) into `js/osm.js`:

- **Roads**: trunk/primary/secondary/tertiary roads are rasterised at game scale, skeletonised (merging dual
  carriageways and junction clutter), traced into a graph, pruned, simplified and Chaikin-smoothed. Class,
  name and one-way direction come from the nearest OSM ways. Bridges are detected where roads cross water.
- **Thames / docks / canals / parks**: real OSM geometry, projected with the game's `G.ll` projection.
- **Rail**: surface tracks become corridors with per-point track counts and level (ground, viaduct, cutting).
  Every line is routed along real OSM track geometry between its stations, with tunnel flags, so trains
  follow true curves; Underground sections are never drawn at street level.

Rebuild (needs numpy, pillow, scipy, scikit-image and Overpass JSON files in `<osm_dir>`):

```bash
python3 tools/build_map.py <osm_dir> js/osm.js
```

`G.validateWorld()` (browser console) runs automated geometry checks: buildings vs roads/rail/water/parks,
landmarks vs roads, road-graph connectivity, dead ends, and station-to-line alignment.
