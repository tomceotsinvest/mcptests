# Seventh Avenue Local: subway driving simulator

A first-person 3D driving simulator (Three.js) for one short piece of the 1 line under Seventh Avenue: **34 St–Penn Station → 28 St → 23 St → 18 St → 14 St**, southbound local.

## Run

The project uses only static files, so any local web server works:

```bash
cd subway-sim && python3 -m http.server 8000
```

Then open http://localhost:8000 and click **Start service**. Three.js r170 is vendored in `vendor/three` (MIT licence), so the game needs no build step and no network access.

## Controls (fictional, simplified)

| Key | Action |
|---|---|
| W / ↑, S / ↓ | Combined power/brake lever: P4…P1, C (coast), B1…B4 |
| Space | Emergency brake |
| O / C | Open / close doors (doors open only when every car is at the platform) |
| X (hold) | Slow back-up after an overrun |
| 1 / 2 / 3 | Cab / passenger car / outside camera |
| Mouse | Click to look around (pointer lock). In the outside view, drag to orbit and scroll to zoom. |
| H / M / R | Hide HUD / mute / restart after the results screen |

Fictional automatic safety system: 30 mph in the tunnels and 20 mph while any part of the train is along a platform. Overspeed applies the brakes automatically. Traction is cut while the doors are open, and there is end-of-service overrun protection.

## Route scale

All geometry is in metres. Station centres sit on their named cross streets on the Manhattan grid, at about 80.5 m per block (20 blocks ≈ 1 mile). This gives spacings of about 483 m, 402 m, 402 m and 322 m, and a total of about 1.61 km. **These figures are approximations:** the real platform centres are offset from their streets by up to about 50 m. Platforms are 172 m long, to fit ten 51-ft R62A-style cars (162 m). The gentle curves (radius over 1 km) and the ≤2 % dips between stations are fictionalised.

## Open-air section (fictional)

Between 23 St and 18 St the line comes up into a short open cutting, about 170 m from portal to portal. It isn't real: the actual 1 line is underground the whole way here. The cutting has retaining walls with graffiti, chain-link fences, overbridges carrying 21 St and 20 St, streets with moving traffic, buildings with rooftop water tanks, a sky, and sunlight with shadows. Exposure adapts gradually when you leave or enter the tunnel, and the sound changes outdoors (less echo, traffic noise). Sunlight is confined to the area around the cutting, so it never leaks into the tunnels.

## Files

- `src/route.js`: station positions, the track centreline (curves and gradients) and the spacing notes
- `src/world.js`: continuous track (rails, sleepers, third rail) and the tunnel sections (walls, steel columns, beams, cables, lamps, signals), instanced and chunked for culling
- `src/stations.js`: per-station styles (column colour, tile frieze, mosaic tablet, platform width, ceiling height, floor, furniture, lighting, signage) and stair entrances
- `src/train.js`: the 10-car R62A-inspired train (shaped shell with real window and door openings, instanced sliding doors, bogies, interiors)
- `src/cab.js`: the 3D driving cab (instrument column, live gauges, operator display, levers, seat, cab light with shadows, windscreen glass and reflection layer)
- `src/sim.js`: physics (jerk-limited traction and braking, resistance, gradients), safety logic, timetable and scoring
- `src/passengers.js`: articulated passengers with destinations, door queues, boarding and alighting
- `src/audio.js`: procedural Web Audio sound (motors, rolling noise, rail joints, flange and brake squeal, reverb, doors, chime, ambience, ventilation). Announcements use the browser's speech synthesis.
- `src/outdoor.js`: the open cutting, street level, buildings, bridges, traffic, sky and sun
- `src/textures.js`: procedurally generated canvas textures (tiles, mosaics, concrete, brick, brushed steel, signs, ads)

## Notes and limitations

- No external images or 3D models are used. Every texture and model is generated procedurally from the supplied reference photos, so no licensed third-party assets are included.
- The station layouts are simplified and original. Every station uses side platforms on the right (west) side; the real 34 St and 14 St have island platforms.
- There is no screen-space ambient occlusion pass. Occlusion and grime are baked into the textures.
- Debug URL parameters: `?s=<metres>` starts the train at a position, `cam=ext|pax`, `ts=<time scale>`, `auto=1` skips the start panel, and `fly=x,y,s,yaw,pitch` sets a free camera for screenshots.
