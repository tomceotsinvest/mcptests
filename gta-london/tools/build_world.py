#!/usr/bin/env python3
"""GTA LONDON world builder (real scale).

Reads OpenStreetMap extracts (Overpass JSON; data (c) OpenStreetMap contributors, ODbL 1.0)
and writes js/osm.js for a compact central-London area at a single consistent scale:
    1 world px = 0.125 m  (8 px per metre)

Everything (roads, pavements, buildings, tracks, platforms, vehicles, people) shares this scale.

usage: python3 tools/build_world.py <osm_dir> js/osm.js
needs: roads.json rail.json nature.json blds.json pois.json thames.json  (see README)
"""
import json, math, sys, os, collections, heapq, re
import numpy as np
from scipy.spatial import cKDTree

SRC, OUT = sys.argv[1], sys.argv[2]
PXM = 8.0                                    # px per metre
LON0, LAT0 = -0.1610, 51.5370                # north-west corner
KX = PXM * 111320.0 * math.cos(math.radians(51.514))
KY = PXM * 111250.0
W, H = 49664, 40448                          # 97 x 79 chunks of 512 px
def P(lat, lon): return ((lon - LON0) * KX, (LAT0 - lat) * KY)
def load(n):
    try: return json.load(open(os.path.join(SRC, n)))['elements']
    except Exception as e: print('  missing', n, e); return []
def inside(x, y, m=0): return -m <= x <= W + m and -m <= y <= H + m
def plen(p): return sum(math.dist(p[i], p[i + 1]) for i in range(len(p) - 1))
def rdp(pts, eps):
    if len(pts) < 3: return list(pts)
    a, b = pts[0], pts[-1]; dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy)
    best, bi = -1.0, 0
    for i in range(1, len(pts) - 1):
        q = pts[i]
        d = abs(dx * (a[1] - q[1]) - dy * (a[0] - q[0])) / L if L > 1e-9 else math.dist(q, a)
        if d > best: best, bi = d, i
    if best > eps: return rdp(pts[:bi + 1], eps)[:-1] + rdp(pts[bi:], eps)
    return [a, b]
def turn(a, b, c):
    v1 = (b[0] - a[0], b[1] - a[1]); v2 = (c[0] - b[0], c[1] - b[1])
    l1, l2 = math.hypot(*v1), math.hypot(*v2)
    if l1 < 1e-9 or l2 < 1e-9: return 0
    return math.degrees(math.acos(max(-1, min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2)))))
def smooth(pts, iters=2, keep_angle=55):
    """Chaikin smoothing that keeps endpoints and genuine corners (> keep_angle deg)."""
    if len(pts) < 3: return pts
    out = [pts[0]]; seg = [pts[0]]
    for i in range(1, len(pts) - 1):
        seg.append(pts[i])
        if turn(pts[i - 1], pts[i], pts[i + 1]) > keep_angle:
            out += _ch(seg, iters)[1:]; seg = [pts[i]]
    seg.append(pts[-1]); out += _ch(seg, iters)[1:]
    return out
def _ch(p, it):
    for _ in range(it):
        if len(p) < 3: return p
        o = [p[0]]
        for i in range(len(p) - 1):
            a, b = p[i], p[i + 1]
            if math.dist(a, b) < 6: o.append(b) if i == len(p) - 2 else None; continue
            o.append((a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25)); o.append((a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75))
        if o[-1] != p[-1]: o.append(p[-1])
        p = o
    return p
def thin(pts, mind):
    o = [pts[0]]
    for q in pts[1:-1]:
        if math.dist(q, o[-1]) >= mind: o.append(q)
    if len(o) > 1 and math.dist(o[-1], pts[-1]) < mind * .5: o.pop()
    o.append(pts[-1]); return o
def flat(pts): return [round(v) for q in pts for v in q]
def area(r): return 0.5 * abs(sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))))
def chain(segs, tol=1.5):
    segs = [list(s) for s in segs]; out = []
    while segs:
        cur = segs.pop(0); grew = True
        while grew and not (len(cur) > 3 and math.dist(cur[0], cur[-1]) < tol):
            grew = False
            for i, s in enumerate(segs):
                if math.dist(cur[-1], s[0]) < tol: cur += s[1:]
                elif math.dist(cur[-1], s[-1]) < tol: cur += s[::-1][1:]
                elif math.dist(cur[0], s[-1]) < tol: cur = s + cur[1:]
                elif math.dist(cur[0], s[0]) < tol: cur = s[::-1] + cur[1:]
                else: continue
                segs.pop(i); grew = True; break
        out.append(cur)
    return out
def pip(poly, x, y):
    c = False; n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[i - 1]
        if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]: c = not c
    return c
names = []; nidx = {}
def NI(n):
    if not n: return -1
    if n not in nidx: nidx[n] = len(names); names.append(n)
    return nidx[n]

# ============================================================= ROADS
CLS = {'motorway': 'A', 'trunk': 'A', 'primary': 'A', 'secondary': 'B', 'tertiary': 'B', 'motorway_link': 'A', 'trunk_link': 'A',
       'primary_link': 'A', 'secondary_link': 'B', 'tertiary_link': 'B', 'residential': 'C', 'unclassified': 'C', 'living_street': 'C',
       'service': 'S', 'pedestrian': 'P'}
LANE_M = {'A': 3.3, 'B': 3.2, 'C': 2.9, 'S': 3.0, 'P': 3.0}
PAVE_M = {'A': 3.6, 'B': 3.0, 'C': 2.3, 'S': 1.3, 'P': 0.0}
ways = []
for e in load('roads.json'):
    t = e['tags']; h = t.get('highway'); c = CLS.get(h)
    if not c or 'geometry' not in e: continue
    if t.get('tunnel') in ('yes', 'building_passage') or t.get('covered') == 'yes' or t.get('area') == 'yes' or t.get('access') in ('private', 'no'): continue
    if h == 'service':
        sv = t.get('service')
        if sv not in (None, 'alley') or not (t.get('name') or sv == 'alley'): continue
    pts = [P(g['lat'], g['lon']) for g in e['geometry']]
    if not any(inside(x, y, 400) for x, y in pts): continue
    ow = 0
    if t.get('oneway') in ('yes', '1', 'true') or t.get('junction') in ('roundabout', 'circular'): ow = 1
    elif t.get('oneway') == '-1': ow = 1; pts = pts[::-1]
    try: lanes = int(str(t.get('lanes', '')).split(';')[0])
    except ValueError: lanes = 0
    if lanes <= 0: lanes = (1 if ow else 2) if c in 'ABCS' else 2
    if c == 'S' and not ow: lanes = min(lanes, 1) if t.get('service') == 'alley' else 2
    lanes = max(1, min(lanes, 5))
    wm = lanes * LANE_M[c]
    if c == 'S': wm = 3.2 if t.get('service') == 'alley' else min(wm, 5.5)
    if c == 'C' and not ow: wm = max(wm, 6.2)
    if c == 'P':
        try: wm = float(str(t.get('width', '8')).replace('m', '').strip())
        except ValueError: wm = 8
        wm = max(4, min(wm, 14))
    bus = 1 if (t.get('busway') or 'bus' in t.get('lanes:psv', '') or t.get('bus:lanes')) else 0
    cyc = 1 if t.get('cycleway') in ('lane', 'track') or t.get('cycleway:left') in ('lane', 'track') or t.get('cycleway:both') in ('lane', 'track') else 0
    br = 1 if t.get('bridge') in ('yes', 'viaduct') else 0
    ways.append({'c': c, 'n': NI(t.get('name') or t.get('ref')), 'l': lanes, 'o': ow, 'w': round(wm * PXM), 'pw': round(PAVE_M[c] * PXM),
                 'b': br, 'r': 1 if t.get('junction') in ('roundabout', 'circular') else 0, 'bus': bus, 'cy': cyc, 'pts': pts})
# junction topology: shared coordinates
key = lambda p: (round(p[0] * 4), round(p[1] * 4))
use = collections.Counter()
for w in ways:
    for i, p in enumerate(w['pts']): use[key(p)] += 1 if 0 < i < len(w['pts']) - 1 else 2
fixed = {k for k, n in use.items() if n >= 2}
out_ways = []
for w in ways:
    pts = w['pts']; segs = [[pts[0]]]
    for p in pts[1:]:
        segs[-1].append(p)
        if key(p) in fixed and p is not pts[-1]: segs.append([p])
    res = []
    for s in segs:
        if len(s) < 2: continue
        s = rdp(s, 1.2)
        if w['c'] != 'P' and len(s) > 2: s = smooth(s, 2, 58)
        s = thin(s, 9)
        res += s if not res else s[1:]
    if len(res) < 2: continue
    o = {k: v for k, v in w.items() if k != 'pts'}; o['p'] = flat(res); out_ways.append(o)
print('roads', len(out_ways), collections.Counter(w['c'] for w in out_ways))

# ============================================================= POIs
pois = load('pois.json')
trees = []; xings = []; sigs = []; bstops = []; entr = []; shops = []
KINDMAP = {'pub': 'pub', 'bar': 'pub', 'cafe': 'cafe', 'restaurant': 'rest', 'fast_food': 'rest', 'bank': 'bank', 'pharmacy': 'conv',
           'post_office': 'conv', 'police': 'police', 'hospital': 'hospital', 'cinema': 'cinema', 'theatre': 'cinema', 'library': 'library',
           'fuel': 'garage', 'museum': 'museum', 'gallery': 'museum', 'hotel': 'hotel'}
for e in pois:
    t = e.get('tags', {}); x, y = P(e['lat'], e['lon'])
    if not inside(x, y): continue
    if t.get('natural') == 'tree': trees.append((x, y))
    elif t.get('highway') == 'crossing': xings.append((x, y, 1 if t.get('crossing') in ('zebra', 'marked', 'uncontrolled') or t.get('crossing_ref') == 'zebra' else 2 if t.get('crossing') == 'traffic_signals' else 0))
    elif t.get('highway') == 'traffic_signals': sigs.append((x, y))
    elif t.get('highway') == 'bus_stop': bstops.append((x, y, t.get('name', '')))
    elif t.get('railway') == 'subway_entrance': entr.append((x, y, t.get('name', '')))
    else:
        k = KINDMAP.get(t.get('amenity')) or KINDMAP.get(t.get('tourism'))
        if not k and t.get('shop'):
            s = t['shop']; k = 'super' if s in ('supermarket',) else 'conv' if s in ('convenience', 'newsagent', 'alcohol', 'chemist') else 'shop'
        if k: shops.append((x, y, k, t.get('name', '')))
print('trees', len(trees), 'crossings', len(xings), 'signals', len(sigs), 'bus stops', len(bstops), 'entrances', len(entr), 'shops', len(shops))

# ============================================================= BUILDINGS
blds = []
shop_kd = cKDTree(np.array([(s[0], s[1]) for s in shops])) if shops else None
BT = {'church': 'church', 'cathedral': 'church', 'chapel': 'church', 'train_station': 'station', 'transportation': 'station', 'hotel': 'hotel',
      'office': 'office', 'commercial': 'office', 'retail': 'shop', 'apartments': 'flats', 'residential': 'flats', 'house': 'house', 'terrace': 'house',
      'roof': 'roof', 'university': 'civic', 'college': 'civic', 'school': 'civic', 'hospital': 'hospital', 'museum': 'museum', 'government': 'civic',
      'civic': 'civic', 'public': 'civic', 'warehouse': 'ware', 'industrial': 'ware', 'construction': 'cons', 'parking': 'garage', 'theatre': 'civic'}
for e in load('blds.json'):
    t = e.get('tags', {})
    rings = []; inner = []
    if e['type'] == 'way' and 'geometry' in e: rings = [[P(g['lat'], g['lon']) for g in e['geometry']]]
    elif e['type'] == 'relation':
        outs = [[P(g['lat'], g['lon']) for g in m['geometry']] for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
        ins = [[P(g['lat'], g['lon']) for g in m['geometry']] for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
        rings = [r for r in chain(outs) if len(r) > 3]; inner = [r for r in chain(ins) if len(r) > 3]
    for r in rings:
        if len(r) < 4: continue
        if math.dist(r[0], r[-1]) < 2: r = r[:-1]
        cx = sum(q[0] for q in r) / len(r); cy = sum(q[1] for q in r) / len(r)
        if not inside(cx, cy): continue
        a = area(r)
        if a < 7 * PXM * PXM: continue
        rr = rdp(r + [r[0]], 2.2)[:-1]
        if len(rr) < 3: continue
        bt = t.get('building', 'yes'); k = BT.get(bt, 'b')
        if t.get('amenity') in KINDMAP: k = KINDMAP[t['amenity']]
        try: lv = float(str(t.get('building:levels', '0')).split(';')[0])
        except ValueError: lv = 0
        try: hm = float(str(t.get('height', '0')).replace('m', '').split(';')[0])
        except ValueError: hm = 0
        if not hm: hm = lv * 3.4 if lv else 0
        flags = 0
        if t.get('layer', '0').lstrip('-').isdigit() and int(t.get('layer', '0')) < 0: continue
        if t.get('min_level') or t.get('building:min_level') or bt in ('roof', 'canopy'): flags |= 1           # overhead only
        nm = t.get('name', '')
        if not nm and shop_kd is not None:
            pass
        blds.append({'k': k, 'h': round(hm), 'n': NI(nm), 'f': flags, 'rs': t.get('roof:shape', ''), 'm': t.get('building:material', ''),
                     'col': t.get('building:colour', ''), 'p': flat(rr), 'in': [flat(rdp(i + [i[0]], 2.2)[:-1]) for i in inner if area(i) > 20 * PXM * PXM]})
# attach POIs to buildings
grid = collections.defaultdict(list); GC = 400
for i, b in enumerate(blds):
    xs = b['p'][0::2]; ys = b['p'][1::2]
    for gx in range(min(xs) // GC, max(xs) // GC + 1):
        for gy in range(min(ys) // GC, max(ys) // GC + 1): grid[(gx, gy)].append(i)
def bat(x, y):
    for i in grid.get((int(x // GC), int(y // GC)), []):
        b = blds[i]; poly = list(zip(b['p'][0::2], b['p'][1::2]))
        if pip(poly, x, y): return i
    return -1
nshop = 0
for (x, y, k, nm) in shops:
    i = bat(x, y)
    if i < 0:  # shop node on facade: test slightly inward points
        for dx, dy in ((8, 0), (-8, 0), (0, 8), (0, -8), (16, 0), (-16, 0), (0, 16), (0, -16)):
            i = bat(x + dx, y + dy)
            if i >= 0: break
    if i < 0: continue
    b = blds[i]; b.setdefault('u', []).append([round(x), round(y), k, NI(nm)]); nshop += 1
print('buildings', len(blds), 'with units', sum(1 for b in blds if 'u' in b), 'units', nshop)

# ============================================================= NATURE / WATER
nat = load('nature.json')
# pedestrian squares mapped as highway areas (Trafalgar Square, Leicester Square, station forecourts...)
ped_areas = [e for e in load('roads.json') if e.get('tags', {}).get('area') == 'yes' and e['tags'].get('highway') in ('pedestrian', 'footway')]
def polys_of(e):
    if e['type'] == 'way' and e.get('geometry'): return [[P(g['lat'], g['lon']) for g in e['geometry']]]
    if e['type'] == 'relation':
        outs = [[P(g['lat'], g['lon']) for g in m['geometry']] for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
        return [r for r in chain(outs) if len(r) > 3]
    return []
areas = []
for e in nat + ped_areas:
    t = e.get('tags', {})
    k = None
    if t.get('leisure') in ('park', 'garden'): k = 'park' if t.get('leisure') == 'park' else 'garden'
    elif t.get('landuse') in ('grass', 'recreation_ground', 'village_green', 'cemetery'): k = 'grass'
    elif t.get('leisure') == 'pitch': k = 'pitch'
    elif t.get('leisure') == 'playground': k = 'play'
    elif t.get('natural') in ('wood', 'scrub'): k = 'wood'
    elif t.get('natural') == 'water' and t.get('water') != 'river' and 'Thames' not in t.get('name', ''): k = 'water'
    elif t.get('waterway') == 'dock': k = 'water'
    elif t.get('amenity') == 'parking': k = 'parking'
    elif t.get('place') == 'square' or 'area:highway' in t or (t.get('area') == 'yes' and t.get('highway') in ('pedestrian', 'footway')): k = 'paved'
    elif t.get('landuse') == 'construction': k = 'cons'
    if not k: continue
    for r in polys_of(e):
        if len(r) < 4 or math.dist(r[0], r[-1]) > 3: continue
        a = area(r)
        if a < 12 * PXM * PXM: continue
        xs = [q[0] for q in r]; ys = [q[1] for q in r]
        if max(xs) < 0 or min(xs) > W or max(ys) < 0 or min(ys) > H: continue
        areas.append({'k': k, 'n': NI(t.get('name', '')), 'a': round(a), 'p': flat(rdp(r, 2.5)[:-1])})
areas.sort(key=lambda a: -a['a'])
print('areas', len(areas), collections.Counter(a['k'] for a in areas))
# Thames riverbank polygon(s) from multipolygon member ways
th = [[P(g['lat'], g['lon']) for g in e['geometry']] for e in load('thames.json') if e.get('geometry')]
rings = [r for r in chain(th, 2.0) if len(r) > 10 and math.dist(r[0], r[-1]) < 3]
thames = []
for r in rings:
    xs = [q[0] for q in r]; ys = [q[1] for q in r]
    if max(xs) < -2000 or min(xs) > W + 2000 or max(ys) < -2000 or min(ys) > H + 2000: continue
    # clip far-away vertices to a margin box (keeps polygon valid enough for rendering/collision inside the map)
    rr = [(min(max(x, -3000), W + 3000), min(max(y, -3000), H + 3000)) for x, y in r]
    thames.append(flat(rdp(rr, 3.0)))
thc = [[P(g['lat'], g['lon']) for g in e['geometry']] for e in nat if e.get('geometry') and e.get('tags', {}).get('waterway') == 'river' and 'Thames' in e['tags'].get('name', '')]
thc = max(chain(thc, 3.0), key=plen) if thc else []
if thc and thc[0][0] > thc[-1][0]: thc = thc[::-1]
thames_c = flat(rdp(thc, 4.0)) if thc else []
canals = [flat(rdp([P(g['lat'], g['lon']) for g in e['geometry']], 2.0)) for e in nat if e.get('geometry') and e.get('tags', {}).get('waterway') == 'canal'
          and e['tags'].get('tunnel') != 'yes' and math.dist(P(e['geometry'][0]['lat'], e['geometry'][0]['lon']), P(e['geometry'][-1]['lat'], e['geometry'][-1]['lon'])) > 5]
print('thames centreline pts', len(thames_c) // 2, 'canals', len(canals))
print('thames rings', len(thames), [len(t) // 2 for t in thames])

# ============================================================= RAIL
rail = [e for e in load('rail.json') if e.get('geometry')]
tracks = []; plats = []; sheds = []
for e in rail:
    t = e['tags']; pts = [P(g['lat'], g['lon']) for g in e['geometry']]
    rw = t.get('railway')
    if t.get('building') in ('train_station', 'transportation') or (rw == 'station' and len(pts) > 3):
        if area(pts) > 400 * PXM * PXM: sheds.append({'n': NI(t.get('name', '')), 'p': flat(rdp(pts, 3)[:-1])})
        continue
    if rw == 'platform' or t.get('public_transport') == 'platform':
        if t.get('location') == 'underground' or t.get('tunnel') == 'yes' or t.get('indoor') == 'yes': continue
        lvl = str(t.get('level', '0')).split(';')[0]
        try:
            if float(lvl) < 0 or int(t.get('layer', '0')) < 0: continue
        except ValueError: pass
        closed = math.dist(pts[0], pts[-1]) < 1 and len(pts) > 3
        plats.append({'a': 1 if closed else 0, 'p': flat(rdp(pts, 1.5)), 'r': t.get('ref', '')})
        continue
    if rw not in ('rail', 'subway', 'light_rail'): continue
    if t.get('tunnel') in ('yes', 'building_passage') or t.get('covered') == 'yes': continue
    if t.get('location') == 'underground': continue
    try: layer = int(t.get('layer', '0'))
    except ValueError: layer = 0
    lv = 1 if (t.get('bridge') in ('yes', 'viaduct', 'cantilever') or layer >= 1) else (-1 if (t.get('cutting') == 'yes' or layer < 0) else 0)
    s = thin(smooth(rdp(pts, 0.8), 2, 70), 10)
    tracks.append({'k': {'rail': 0, 'subway': 1, 'light_rail': 2}[rw], 'v': lv, 'sv': 1 if t.get('service') in ('siding', 'yard', 'spur') else 0, 'p': flat(s)})
print('tracks', len(tracks), collections.Counter(t['v'] for t in tracks), 'platforms', len(plats), 'sheds', len(sheds))

# ----- line routing on the full OSM track graph (tunnels included)
rkey = lambda g: (round(g['lat'] * 1e7), round(g['lon'] * 1e7))
adj = collections.defaultdict(list); npos = {}; wtag = {}
for e in rail:
    t = e['tags']
    if t.get('railway') not in ('rail', 'subway', 'light_rail'): continue
    wtag[e['id']] = t; g = e['geometry']
    lvl = 'T' if t.get('tunnel') in ('yes', 'building_passage') or t.get('location') == 'underground' else ('E' if (t.get('bridge') or (t.get('layer', '0').lstrip('-').isdigit() and int(t.get('layer', '0')) > 0)) else ('C' if t.get('cutting') == 'yes' else 'G'))
    for i in range(len(g) - 1):
        a, b = rkey(g[i]), rkey(g[i + 1]); npos[a] = P(g[i]['lat'], g[i]['lon']); npos[b] = P(g[i + 1]['lat'], g[i + 1]['lon'])
        L = math.dist(npos[a], npos[b])
        adj[a].append((b, L, e['id'], lvl)); adj[b].append((a, L, e['id'], lvl))
keys = list(npos); kpos = np.array([npos[k] for k in keys]); nkd = cKDTree(kpos)
nb = 0
for i in [i for i, k in enumerate(keys) if len(adj[k]) == 1]:
    for j in nkd.query_ball_point(kpos[i], 3 * PXM):
        a, b = keys[i], keys[j]
        if a == b or any(x[0] == b for x in adj[a]): continue
        L = math.dist(npos[a], npos[b]); wid = adj[a][0][2]; lv = adj[a][0][3]
        adj[a].append((b, L + 40, wid, lv)); adj[b].append((a, L + 40, wid, lv)); nb += 1
print('rail graph nodes', len(keys), 'gap links', nb)
def mt(t, pref):
    s = (t.get('name', '') + '|' + t.get('line', '') + '|' + t.get('operator', '') + '|' + t.get('ref', '')).lower()
    return any(m in s for m in pref)

net = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'network.json')))
STN = {s['id']: s for s in net['stations']}
def route(pa, pb, pref, kind, start, avoid, radius=260 * PXM):
    def cands(p, r):
        idx = nkd.query_ball_point(p, r); idx.sort(key=lambda j: math.dist(kpos[j], p))
        good = [keys[j] for j in idx if any(wtag[x[2]].get('railway') in kind for x in adj[keys[j]])]
        best = [k for k in good if pref and any(mt(wtag[x[2]], pref) for x in adj[k])]
        return best[:40] or good[:20]
    A = [start] if start else cands(pa, radius); Bs = set(cands(pb, radius))
    if not A or not Bs: return None
    dist = {}; prev = {}; pq = []
    for a in A: dist[a] = 0 if start else 3 * math.dist(npos[a], pa); heapq.heappush(pq, (dist[a], 0, a))
    goal = None; done = set()
    while pq:
        d, _, u = heapq.heappop(pq)
        if u[0] == 'SINK': goal = u[1]; break
        if d > dist.get(u, 1e18) or u in done: continue
        done.add(u)
        if u in Bs: heapq.heappush(pq, (d + 3 * math.dist(npos[u], pb), 1, ('SINK', u)))
        if d > 1.2e6: break
        for v, L, wid, lv in adj[u]:
            t = wtag[wid]; m = 1.0
            if t.get('railway') not in kind: m *= 5
            if pref and not mt(t, pref): m *= 3
            if t.get('service') in ('siding', 'yard', 'crossover', 'spur'): m *= 4
            if wid in avoid: m *= 2.2
            nd = d + L * m
            if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = (u, wid, lv); heapq.heappush(pq, (nd, 0, v))
    if goal is None: return None
    path = [(npos[goal], None, 'G', goal)]; u = goal
    while u in prev: u, wid, lv = prev[u]; path.append((npos[u], wid, lv, u))
    path = path[::-1]
    # level of point i = level of edge i->i+1
    return [(path[i][0], path[i + 1][1] if i + 1 < len(path) else path[i][1], path[i + 1][2] if i + 1 < len(path) else path[i][2], path[i][3]) for i in range(len(path))]
lines_out = {}
for L in net['lines']:
    stops = L['s']; kind = {'tube': ('subway',), 'nr': ('rail',), 'elz': ('rail', 'subway'), 'tl': ('rail',)}[L['t']]
    pref = L.get('osm', [])
    res = {}
    for dirn in ('f', 'b'):
        avoid = res.get('used', set()) if dirn == 'b' else set()
        pts, lv, used, last = [], [], set(), None; ok = True
        for i in range(len(stops) - 1):
            a, b = STN[stops[i]], STN[stops[i + 1]]
            pa, pb = P(a['ll'][0], a['ll'][1]), P(b['ll'][0], b['ll'][1])
            r = route(pa, pb, pref, kind, last, avoid)
            if r and plen([q[0] for q in r]) > 2.2 * math.dist(pa, pb) + 600 * PXM: print('  detour', L['id'], dirn, stops[i], stops[i + 1]); r = None
            if not r and last: r = route(pa, pb, pref, kind, None, avoid)
            if not r:
                ok = False; print('  no route', L['id'], dirn, stops[i], stops[i + 1])
                n = max(2, int(math.dist(pa, pb) / 80)); r = [((pa[0] + (pb[0] - pa[0]) * k / n, pa[1] + (pb[1] - pa[1]) * k / n), None, 'T', None) for k in range(n + 1)]
                last = None
            else: last = r[-1][3]
            for q in r:
                if q[1]: used.add(q[1])
            seg = r if not pts else r[1:]
            pts += [q[0] for q in seg]; lv += [q[2] for q in seg]
        # simplify per level run, then smooth
        op, ol = [], []; i = 0
        while i < len(pts):
            j = i
            while j + 1 < len(pts) and lv[j + 1] == lv[i]: j += 1
            run = pts[i:j + 2] if j + 1 < len(pts) else pts[i:j + 1]
            rr = rdp(run, 0.6)
            if op: rr = rr[1:]
            op += rr; ol += [lv[i]] * len(rr); i = j + 1
        sm = smooth(op, 2, 80); okd = cKDTree(np.array(op)); _, ii = okd.query(np.array(sm)); sl = [ol[k] for k in ii]
        th_ = thin(sm, 12); tkd = cKDTree(np.array(sm)); _, jj = tkd.query(np.array(th_))
        res[dirn] = {'p': flat(th_), 'v': ''.join(sl[k] for k in jj)}
        res['used'] = used
    lines_out[L['id']] = {'f': res['f'], 'b': res['b']}
    f = res['f']['v']; print('line', L['id'], 'pts', len(f), 'tunnel %d%%' % (100 * f.count('T') // max(1, len(f))))

out = {'pxm': PXM, 'lon0': LON0, 'lat0': LAT0, 'kx': KX, 'ky': KY, 'W': W, 'H': H, 'names': names,
       'roads': out_ways, 'blds': blds, 'areas': areas, 'thames': thames, 'thames_c': thames_c, 'canals': canals, 'tracks': tracks, 'plats': plats, 'sheds': sheds,
       'trees': flat(trees), 'xings': [[round(x), round(y), k] for x, y, k in xings], 'sigs': flat(sigs),
       'bstops': [[round(x), round(y), NI(n)] for x, y, n in bstops], 'entr': [[round(x), round(y), NI(n)] for x, y, n in entr], 'lines': lines_out, 'net': net}
with open(OUT, 'w') as f:
    f.write('// Generated by tools/build_world.py from OpenStreetMap data (c) OpenStreetMap contributors, ODbL 1.0. Scale: 8 px = 1 m.\n')
    f.write("'use strict';\nwindow.G.OSM = ")
    json.dump(out, f, separators=(',', ':'))
    f.write(';\n')
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
