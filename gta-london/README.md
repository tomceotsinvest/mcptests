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
