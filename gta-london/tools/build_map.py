#!/usr/bin/env python3
"""Offline map builder for GTA LONDON.

Reads OpenStreetMap extracts (Overpass JSON, (c) OpenStreetMap contributors, ODbL)
and writes js/osm.js: a game-scale road graph, Thames centreline, parks, water,
surface rail corridors (with track counts / viaduct flags) and per-line routed
rail alignments (with tunnel flags).

usage: python3 tools/build_map.py <osm_dir> <out_js>
Expected files in osm_dir: roads.json rail.json river.json parks.json water.json
"""
import json, math, sys, heapq, collections, os
import numpy as np
from PIL import Image, ImageDraw
from skimage.morphology import skeletonize
from scipy.spatial import cKDTree
from scipy import ndimage

SRC, OUT = sys.argv[1], sys.argv[2]
W, H = 12000, 8500
def P(lat, lon): return ((lon + 0.25) * 44444.0, (51.575 - lat) * 71375.0)
def load(n):
    p = os.path.join(SRC, n)
    try: return json.load(open(p))['elements']
    except Exception: print('  (missing/invalid', n, ')'); return []

def rdp(pts, eps):
    if len(pts) < 3: return pts
    a, b = np.array(pts[0]), np.array(pts[-1]); d = b - a; L = np.hypot(*d)
    best, bi = -1, 0
    for i in range(1, len(pts) - 1):
        q = np.array(pts[i])
        dist = abs(d[0] * (a[1] - q[1]) - d[1] * (a[0] - q[0])) / L if L > 1e-9 else np.hypot(*(q - a))
        if dist > best: best, bi = dist, i
    if best > eps: return rdp(pts[:bi + 1], eps)[:-1] + rdp(pts[bi:], eps)
    return [pts[0], pts[-1]]

def chaikin(pts, it=2):
    for _ in range(it):
        if len(pts) < 3: return pts
        o = [pts[0]]
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            o.append((a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25))
            o.append((a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75))
        o.append(pts[-1]); pts = o
    return pts

def thin(pts, mind):
    o = [pts[0]]
    for p in pts[1:-1]:
        if math.dist(p, o[-1]) >= mind: o.append(p)
    if len(o) > 1 and math.dist(o[-1], pts[-1]) < mind * 0.5: o.pop()
    o.append(pts[-1]); return o

def plen(p): return sum(math.dist(p[i], p[i + 1]) for i in range(len(p) - 1))

# ---------------- skeleton graph tracing
def trace(sk):
    """8-connected skeleton -> (nodes[(x,y)], edges[(na, nb, [(x,y)...])]) in cell coords."""
    ys, xs = np.nonzero(sk); S = set(zip(xs.tolist(), ys.tolist()))
    NB = [(-1, -1), (0, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (0, 1), (1, 1)]
    def nbs(p): return [(p[0] + dx, p[1] + dy) for dx, dy in NB if (p[0] + dx, p[1] + dy) in S]
    deg = {p: len(nbs(p)) for p in S}
    junc = {p for p in S if deg[p] != 2}
    # cluster junction pixels
    cl = {}; nodes = []
    for p in junc:
        if p in cl: continue
        st = [p]; cl[p] = len(nodes); mem = [p]
        while st:
            q = st.pop()
            for r in nbs(q):
                if r in junc and r not in cl: cl[r] = len(nodes); st.append(r); mem.append(r)
        nodes.append((sum(m[0] for m in mem) / len(mem), sum(m[1] for m in mem) / len(mem)))
    edges = []; used = set()
    for p in junc:
        for q in nbs(p):
            if q in junc: continue
            if (p, q) in used: continue
            path = [p, q]; prev, cur = p, q
            while cur not in junc:
                nx = [r for r in nbs(cur) if r != prev and r not in path[-3:]]
                if not nx: break
                # prefer non-diagonal continuation consistency: just take first
                nxt = nx[0]
                for r in nx:
                    if r in junc: nxt = r; break
                prev, cur = cur, nxt; path.append(cur)
            if cur not in junc: continue
            used.add((p, q)); used.add((cur, path[-2]))
            edges.append((cl[p], cl[cur], path))
    return nodes, edges

# =============================================================== ROADS
CLS = {'motorway': 'A', 'trunk': 'A', 'primary': 'A', 'secondary': 'B', 'tertiary': 'C'}
RANK = {'A': 3, 'B': 2, 'C': 1}
roads = [e for e in load('roads.json') if e['type'] == 'way' and e['tags'].get('highway') in CLS
         and e['tags'].get('tunnel') not in ('yes', 'building_passage') and e['tags'].get('covered') != 'yes'
         and e['tags'].get('area') != 'yes']
CS = 6  # raster cell (world px)
GW, GH = W // CS, H // CS
img = Image.new('L', (GW, GH), 0); dr = ImageDraw.Draw(img)
WID = {'A': 6, 'B': 5, 'C': 4}
samp = []  # kd samples: x, y, dx, dy, rank, oneway, nameidx
names = []; nidx = {}
def name_i(n):
    if not n: return -1
    if n not in nidx: nidx[n] = len(names); names.append(n)
    return nidx[n]
for w in roads:
    t = w['tags']; c = CLS[t['highway']]
    pts = [P(g['lat'], g['lon']) for g in w['geometry']]
    cp = [(x / CS, y / CS) for x, y in pts]
    dr.line(cp, fill=255, width=WID[c])
    for (x, y) in cp: dr.ellipse([x - WID[c] / 2, y - WID[c] / 2, x + WID[c] / 2, y + WID[c] / 2], fill=255)
    ow = 1 if t.get('oneway') in ('yes', '1', 'true') or t.get('junction') == 'roundabout' else (-1 if t.get('oneway') == '-1' else 0)
    ni = name_i(t.get('name') or t.get('ref'))
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]; L = math.dist(a, b)
        if L < 1e-6: continue
        n = max(1, int(L / 6))
        for k in range(n):
            f = (k + .5) / n
            samp.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (b[0] - a[0]) / L, (b[1] - a[1]) / L, RANK[c], ow, ni, w['id'], 1 if t.get('junction') == 'roundabout' else 0))
samp = np.array(samp); kd = cKDTree(samp[:, :2])
mask = np.array(img) > 0
mask = ndimage.binary_closing(mask, iterations=2)
# fill tiny holes (< ~ 30x30 m) that come from junction clutter / slip roads
holes = ~mask; lab, nl = ndimage.label(holes); sizes = ndimage.sum(holes, lab, range(1, nl + 1))
small = np.isin(lab, np.nonzero(sizes < 40)[0] + 1); mask |= small
sk = skeletonize(mask)
nodes, edges = trace(sk)
print('raw skeleton', len(nodes), 'nodes', len(edges), 'edges')

# graph cleanup -------------------------------------------------------
nodes = [[x * CS + CS / 2, y * CS + CS / 2] for x, y in nodes]
edges = [[a, b, [(x * CS + CS / 2, y * CS + CS / 2) for x, y in p]] for a, b, p in edges]
for e in edges: e[2][0] = tuple(nodes[e[0]]); e[2][-1] = tuple(nodes[e[1]])
def degs():
    d = collections.Counter()
    for a, b, _ in edges: d[a] += 1; d[b] += 1
    return d
# prune spurs (short dangling bits from skeletonisation)
for it in range(4):
    d = degs(); before = len(edges)
    edges = [e for e in edges if not ((d[e[0]] == 1 or d[e[1]] == 1) and plen(e[2]) < 110 and e[0] != e[1])]
    edges = [e for e in edges if not (e[0] == e[1] and plen(e[2]) < 200)]
    if len(edges) == before: break
# merge junction clusters joined by very short edges
par = list(range(len(nodes)))
def fd(i):
    while par[i] != i: par[i] = par[par[i]]; i = par[i]
    return i
for a, b, p in edges:
    if a != b and plen(p) < 46: par[fd(a)] = fd(b)
grp = collections.defaultdict(list)
for i in range(len(nodes)): grp[fd(i)].append(i)
for r, mem in grp.items():
    if len(mem) > 1:
        nodes[r] = [sum(nodes[m][0] for m in mem) / len(mem), sum(nodes[m][1] for m in mem) / len(mem)]
ne = []
for a, b, p in edges:
    A, B = fd(a), fd(b)
    if A == B and plen(p) < 300: continue
    p = list(p); p[0] = tuple(nodes[A]); p[-1] = tuple(nodes[B]); ne.append([A, B, p])
edges = ne
# merge chains through degree-2 nodes so smoothing runs over whole streets
def merge2():
    global edges
    while True:
        d = degs(); inc = collections.defaultdict(list)
        for i, (a, b, p) in enumerate(edges): inc[a].append(i); inc[b].append(i)
        done = True; dead = set()
        for n, l in inc.items():
            if d[n] != 2 or len(l) != 2 or l[0] == l[1] or l[0] in dead or l[1] in dead: continue
            e1, e2 = edges[l[0]], edges[l[1]]
            p1 = e1[2] if e1[1] == n else e1[2][::-1]; s1 = e1[0] if e1[1] == n else e1[1]
            p2 = e2[2] if e2[0] == n else e2[2][::-1]; s2 = e2[1] if e2[0] == n else e2[0]
            if s1 == n or s2 == n: continue
            edges[l[0]] = [s1, s2, p1 + p2[1:]]; dead.add(l[1]); done = False
        edges = [e for i, e in enumerate(edges) if i not in dead]
        if done: break
merge2()
# keep largest connected component
par = list(range(len(nodes)))
for a, b, _ in edges: par[fd(a)] = fd(b)
cnt = collections.Counter(fd(a) for a, b, _ in edges); big = cnt.most_common(1)[0][0]
edges = [e for e in edges if fd(e[0]) == big]
print('clean graph', len(edges), 'chains')

# attributes from nearest OSM samples, smoothing
ways = []
for a, b, p in edges:
    pp = rdp(p, 3.0)
    pp = chaikin(pp, 3) if len(pp) > 2 else pp
    pp = thin(pp, 14)
    # sample attributes along chain
    ranks = collections.Counter(); nm = collections.Counter(); owv = []; rb = 0; n = 0
    for i in range(len(p)):
        if i % 3: continue
        x, y = p[i]
        idx = kd.query_ball_point((x, y), 26)
        if not idx: continue
        n += 1; s = samp[idx]
        _, j0 = kd.query((x, y)); rk = int(samp[j0][4]); ranks[rk] += 1
        for j in idx:
            if samp[j][6] >= 0 and samp[j][4] == rk: nm[int(samp[j][6])] += 1
        if (s[:, 8] > 0).mean() > .6: rb += 1
        # one-way: all nearby carriageways oneway and same direction
        if i + 3 < len(p):
            tx, ty = p[i + 3][0] - x, p[i + 3][1] - y; tl = math.hypot(tx, ty) or 1
            dots = [(samp[j][2] * tx + samp[j][3] * ty) / tl * samp[j][5] for j in idx if samp[j][4] == rk]
            ows = [samp[j][5] for j in idx if samp[j][4] == rk]
            if ows and all(o != 0 for o in ows):
                owv.append(1 if all(dd > .5 for dd in dots) else (-1 if all(dd < -.5 for dd in dots) else 0))
            else: owv.append(0)
    rk = ranks.most_common(1)[0][0] if ranks else 1
    cls = {3: 'A', 2: 'B', 1: 'C'}[rk]
    name = names[nm.most_common(1)[0][0]] if nm else ''
    ow = 0
    if owv and len(owv) >= 2:
        if sum(1 for v in owv if v == 1) / len(owv) > .8: ow = 1
        elif sum(1 for v in owv if v == -1) / len(owv) > .8: ow = -1
    if ow == -1: pp = pp[::-1]
    if cls == 'A': ow = 0  # trunk roads modelled two-way
    ways.append({'c': cls, 'n': name, 'o': 1 if ow else 0, 'r': 1 if n and rb / n > .6 else 0,
                 'p': [round(v) for q in pp for v in q]})
print('ways', len(ways), collections.Counter(w['c'] for w in ways), 'oneway', sum(w['o'] for w in ways))

# =============================================================== RIVER (Thames centreline)
riv = load('river.json')
th = [[P(g['lat'], g['lon']) for g in e['geometry']] for e in riv if e['type'] == 'way' and e['tags'].get('name') == 'River Thames' and e['tags'].get('waterway') == 'river']
# chain segments by endpoints
def chain(segs, tol=2.0):
    segs = [list(s) for s in segs]; out = []
    while segs:
        cur = segs.pop(0); grew = True
        while grew:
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
thc = max(chain(th), key=plen)
if thc[0][0] > thc[-1][0]: thc = thc[::-1]
thc = thin(chaikin(rdp(thc, 6), 2), 30)
print('thames pts', len(thc), 'len', round(plen(thc)))

# =============================================================== PARKS + WATER polygons
def polys_of(els, keyf):
    out = []
    for e in els:
        t = e.get('tags', {})
        k = keyf(t)
        if not k: continue
        rings = []
        if e['type'] == 'way' and 'geometry' in e:
            rings = [[P(g['lat'], g['lon']) for g in e['geometry']]]
        elif e['type'] == 'relation':
            segs = [[P(g['lat'], g['lon']) for g in m['geometry']] for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
            rings = [r for r in chain(segs) if len(r) > 3]
        for r in rings:
            if len(r) < 4: continue
            a = 0.5 * abs(sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1)))
            out.append((k, t.get('name', ''), a, r))
    return out
def pk(t):
    v = t.get('leisure') or t.get('landuse')
    return {'park': 'park', 'common': 'park', 'garden': 'garden', 'recreation_ground': 'park', 'cemetery': 'cem', 'village_green': 'park'}.get(v)
parks = []
for k, n, a, r in polys_of(load('parks.json'), pk):
    if a < (14000 if k == 'park' else 30000): continue
    if k == 'garden' and not n: continue
    rr = rdp(r, 5)
    if len(rr) < 4: continue
    parks.append({'k': k, 'n': n, 'a': round(a), 'p': [round(v) for q in rr for v in q]})
parks.sort(key=lambda p: -p['a'])
# drop parks fully contained in a bigger park (by centroid test, cheap)
def pip(poly, x, y):
    c = False; n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[i - 1]
        if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]: c = not c
    return c
kept = []
for p in parks:
    pts = list(zip(p['p'][::2], p['p'][1::2])); cx = sum(q[0] for q in pts) / len(pts); cy = sum(q[1] for q in pts) / len(pts)
    if any(pip(list(zip(k['p'][::2], k['p'][1::2])), cx, cy) for k in kept[:60]): continue
    kept.append(p)
parks = kept
print('parks', len(parks))
def wk(t):
    if t.get('natural') == 'water' and t.get('water') not in ('river',) and t.get('covered') != 'yes': return 'w'
    if t.get('waterway') in ('dock', 'riverbank') and t.get('name') != 'River Thames': return 'w'
    return None
waters = []
for k, n, a, r in polys_of(load('water.json') + load('river.json'), wk):
    if a < 6000: continue
    # skip Thames itself (we draw it from the centreline)
    if 'Thames' in n: continue
    rr = rdp(r, 4)
    if len(rr) >= 4: waters.append({'n': n, 'p': [round(v) for q in rr for v in q]})
canals = [[P(g['lat'], g['lon']) for g in e['geometry']] for e in riv if e['type'] == 'way' and e['tags'].get('waterway') == 'canal' and e['tags'].get('tunnel') != 'yes']
canals = [thin(rdp(c, 3), 12) for c in chain(canals) if plen(c) > 300]
print('water', len(waters), 'canals', len(canals))

# =============================================================== RAIL
rail = [e for e in load('rail.json') if e['type'] == 'way' and 'geometry' in e]
def is_surface(t):
    return t.get('tunnel') not in ('yes', 'building_passage') and t.get('railway') in ('rail', 'light_rail', 'subway') and t.get('service') not in ('siding', 'yard', 'spur', 'crossover') and t.get('usage') not in ('test', 'industrial')
RC = 6; rimg = Image.new('L', (W // RC, H // RC), 0); rd = ImageDraw.Draw(rimg)
rs = []
for w in rail:
    t = w['tags']
    pts = [P(g['lat'], g['lon']) for g in w['geometry']]
    if not is_surface(t): continue
    el = 1 if (t.get('bridge') in ('yes', 'viaduct') or (t.get('layer', '0').lstrip('-').isdigit() and int(t.get('layer', '0')) >= 1)) else 0
    cut = 1 if t.get('cutting') == 'yes' or (t.get('layer', '0').startswith('-')) else 0
    rd.line([(x / RC, y / RC) for x, y in pts], fill=255, width=3)
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]; L = math.dist(a, b); n = max(1, int(L / 5))
        for k in range(n):
            f = (k + .5) / n; rs.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, w['id'], el, cut))
rs = np.array(rs); rkd = cKDTree(rs[:, :2])
rmask = ndimage.binary_closing(np.array(rimg) > 0, iterations=2)
rsk = skeletonize(rmask)
rn, re_ = trace(rsk)
rn = [[x * RC + RC / 2, y * RC + RC / 2] for x, y in rn]
corr = []
for a, b, p in re_:
    p = [(x * RC + RC / 2, y * RC + RC / 2) for x, y in p]; p[0] = tuple(rn[a]); p[-1] = tuple(rn[b])
    if plen(p) < 30: continue
    pp = thin(chaikin(rdp(p, 2.5), 2), 10)
    tr = []; el = []
    for (x, y) in pp:
        idx = rkd.query_ball_point((x, y), 11)
        ids = set(int(rs[j][2]) for j in idx)
        tr.append(max(1, min(10, len(ids))))
        el.append(1 if idx and rs[idx][:, 3].mean() > .5 else (2 if idx and rs[idx][:, 4].mean() > .5 else 0))
    tr = [int(np.median(tr[max(0, i - 4):i + 5])) for i in range(len(tr))]
    el = [int(np.median(el[max(0, i - 2):i + 3])) for i in range(len(el))]
    corr.append({'p': [round(v) for q in pp for v in q], 't': tr, 'e': el})
print('rail corridors', len(corr), 'pts', sum(len(c['t']) for c in corr))

# ----- line routing on the OSM track graph
key = lambda g: (round(g['lat'] * 1e6), round(g['lon'] * 1e6))
adj = collections.defaultdict(list); npos = {}
def match(t, L):
    s = (t.get('name', '') + '|' + t.get('line', '') + '|' + t.get('operator', '')).lower()
    return any(m in s for m in L)
for w in rail:
    t = w['tags']
    if t.get('railway') not in ('rail', 'light_rail', 'subway'): continue
    g = w['geometry']; tun = 1 if t.get('tunnel') in ('yes', 'building_passage') else 0
    for i in range(len(g) - 1):
        a, b = key(g[i]), key(g[i + 1]); npos[a] = P(g[i]['lat'], g[i]['lon']); npos[b] = P(g[i + 1]['lat'], g[i + 1]['lon'])
        L = math.dist(npos[a], npos[b])
        adj[a].append((b, L, w['id'], tun)); adj[b].append((a, L, w['id'], tun))
wtag = {w['id']: w['tags'] for w in rail}
keys = list(npos.keys()); kpos = np.array([npos[k] for k in keys]); nkd = cKDTree(kpos)
# bridge small gaps between ways that do not share OSM nodes (penalised virtual links)
nb = 0; ends = [i for i, k in enumerate(keys) if len(adj[k]) == 1]
for i in ends:
  for j in nkd.query_ball_point(kpos[i], 26):
    a, b = keys[i], keys[j]
    if a == b or any(x[0] == b for x in adj[a]): continue
    L = math.dist(npos[a], npos[b]); wa = adj[a][0][2]
    adj[a].append((b, L + 30, -wa, 0)); adj[b].append((a, L + 30, -wa, 0)); nb += 1
print('virtual rail links', nb)

js = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'js', 'data.js')).read()
stn_s = js.split('G.STN = `')[1].split('`')[0].split('|')
STN = {stn_s[i]: (float(stn_s[i + 2]), float(stn_s[i + 3])) for i in range(0, len(stn_s) - 3, 4)}
LINES = {
 'BAK': (['bakerloo'], 'subway'), 'CEN': (['central'], 'subway'), 'CIR': (['circle'], 'subway'), 'DIS': (['district'], 'subway'),
 'HAC': (['hammersmith'], 'subway'), 'JUB': (['jubilee'], 'subway'), 'MET': (['metropolitan'], 'subway'), 'NOR': (['northern'], 'subway'),
 'PIC': (['piccadilly'], 'subway'), 'VIC': (['victoria'], 'subway'), 'WAC': (['waterloo & city', 'waterloo and city'], 'subway'),
 'ELZ': (['elizabeth', 'crossrail'], 'rail'), 'SWR': (['south western', 'south west main', 'windsor'], 'rail'), 'SOU': (['brighton', 'southern', 'victoria'], 'rail'),
 'SEA': (['south eastern', 'southeastern', 'charing cross', 'north kent', 'greenwich'], 'rail'), 'GAN': (['great eastern', 'anglia'], 'rail'),
 'DL1': (['docklands', 'dlr'], 'light_rail'), 'DL2': (['docklands', 'dlr'], 'light_rail'),
 'NR': ([], 'rail')}
def route(sa, sb, pref, kind, start):
    pa, pb = P(*sa), P(*sb)
    def cands(p):
        idx = nkd.query_ball_point(p, 220)
        idx.sort(key=lambda j: math.dist(kpos[j], p))
        good = [keys[j] for j in idx if any(wtag[abs(x[2])].get('railway') == kind for x in adj[keys[j]])]
        best = [k for k in good if pref and any(x[2] > 0 and match(wtag[x[2]], pref) for x in adj[k])]
        return best[:30] or good[:12] or [keys[j] for j in idx[:6]]
    A, Bs = ([start] if start else cands(pa)), set(cands(pb))
    if not A or not Bs: return None
    dist = {}; prev = {}; pq = []
    for a in A: dist[a] = math.dist(npos[a], pa); heapq.heappush(pq, (dist[a], a))
    goal = None; tb = np.array(pb)
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18): continue
        if u in Bs: goal = u; break
        if d > 40000: break
        for v, L, wid, tun in adj[u]:
            t = wtag[abs(wid)]; m = 1.0
            if t.get('railway') != kind: m *= 4
            if pref and not match(t, pref): m *= 2.5
            if t.get('service') in ('siding', 'yard', 'crossover'): m *= 3
            nd = d + L * m
            if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = (u, tun); heapq.heappush(pq, (nd, v))
    if goal is None: return None
    path = [(npos[goal], 0, goal)]; u = goal
    while u in prev: u, tun = prev[u]; path.append((npos[u], tun, u))
    return path[::-1]
lines_out = {}
src_lines = js.split('G.LINES = [')[1].split('];')[0]
import re
for m in re.finditer(r"\{id:'(\w+)'.*?s:\[([^\]]*)\]", src_lines):
    lid = m.group(1); stops = re.findall(r"'(\w+)'", m.group(2))
    if lid not in LINES: continue
    pref, kind = LINES[lid]
    if 'loop:1' in m.group(0): stops = stops + [stops[0]]
    pts, tun = [], []; ok = True; last = None
    for i in range(len(stops) - 1):
        r = route(STN[stops[i]], STN[stops[i + 1]], pref, kind, last)
        if not r and last: r = route(STN[stops[i]], STN[stops[i + 1]], pref, kind, None)
        if not r: print('  no route', lid, stops[i], stops[i + 1]); ok = False; r = [(P(*STN[stops[i]]), 1), (P(*STN[stops[i + 1]]), 1)]; last = None
        else: last = r[-1][2]
        sa_, sb_ = P(*STN[stops[i]]), P(*STN[stops[i + 1]]); straight = math.dist(sa_, sb_)
        if r and plen([q for q, _, _ in r]) > 1.7 * straight + 400:
            # OSM track graph detours (missing connection): use a gentle bored-tunnel curve instead
            print('  detour', lid, stops[i], stops[i + 1], round(plen([q for q, _, _ in r])), 'vs', round(straight))
            mx, my = (sa_[0] + sb_[0]) / 2, (sa_[1] + sb_[1]) / 2; nx_, ny_ = -(sb_[1] - sa_[1]) * .12, (sb_[0] - sa_[0]) * .12
            a0 = r[0][0] if pts else sa_
            r = [(((1 - t) ** 2 * a0[0] + 2 * (1 - t) * t * (mx + nx_) + t * t * sb_[0]), ((1 - t) ** 2 * a0[1] + 2 * (1 - t) * t * (my + ny_) + t * t * sb_[1])) for t in [k / 40 for k in range(41)]]
            r = [(q, 1, None) for q in r]; last = None
        seg = [q for q, _, _ in r]; sf = [t for _, t, _ in r]
        if pts: seg, sf = seg[1:], sf[1:]
        pts += seg; tun += sf
    # simplify keeping tunnel transitions: split into runs
    outp, outt = [], []
    i = 0
    while i < len(pts):
        j = i
        while j + 1 < len(pts) and tun[j + 1] == tun[i]: j += 1
        run = pts[i:j + 2] if j + 1 < len(pts) else pts[i:j + 1]
        rr = rdp(run, 2.0)
        if outp: rr = rr[1:]
        outp += rr; outt += [tun[i]] * len(rr)
        i = j + 1
    sm = chaikin(outp, 2)
    # map tunnel flags onto smoothed points via nearest original
    okd = cKDTree(np.array(outp)); _, ii = okd.query(np.array(sm))
    smt = [outt[k] for k in ii]
    th_ = thin(sm, 8); tkd = cKDTree(np.array(sm)); _, jj = tkd.query(np.array(th_))
    lines_out[lid] = {'p': [round(v) for q in th_ for v in q], 't': [smt[k] for k in jj]}
    print('line', lid, len(th_), 'pts', 'tunnel%', round(100 * sum(lines_out[lid]['t']) / len(th_)), '' if ok else '(fallback)')

out = {'ways': ways, 'thames': [round(v) for q in thc for v in q], 'parks': parks, 'water': waters,
       'canals': [[round(v) for q in c for v in q] for c in canals], 'rail': corr, 'lines': lines_out}
with open(OUT, 'w') as f:
    f.write('// Generated by tools/build_map.py from OpenStreetMap data (c) OpenStreetMap contributors, ODbL 1.0.\n')
    f.write("'use strict';\nwindow.G = window.G || {};\nG.OSM = ")
    json.dump(out, f, separators=(',', ':'))
    f.write(';\n')
print('wrote', OUT, os.path.getsize(OUT))
