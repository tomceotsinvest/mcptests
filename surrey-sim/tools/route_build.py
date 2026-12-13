import pickle, math, json, collections
nodes, ways, rels = pickle.load(open('osm/all.pkl','rb'))
path, wl = pickle.load(open('osm/path.pkl','rb'))
LAT0, LON0 = 51.3180, -0.3887; R=6371000.0
KX=math.pi/180*R*math.cos(LAT0*math.pi/180); KY=math.pi/180*R
def xy(n): lat,lon=nodes[n][:2]; return ((lon-LON0)*KX,(lat-LAT0)*KY)
P=[xy(n) for n in path]
# resample path every 5 m
S=[0]
for a,b in zip(P,P[1:]): S.append(S[-1]+math.dist(a,b))
L=S[-1]
def at(s):
    import bisect
    i=max(1,min(len(S)-1,bisect.bisect_left(S,s))); t=(s-S[i-1])/max(1e-9,S[i]-S[i-1])
    a,b=P[i-1],P[i]; return (a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t)
N=int(L//5)+1
pts=[at(i*5) for i in range(N)]
# projection helper (coarse then fine)
def project(p):
    best=(1e18,0,0)
    for i in range(len(pts)-1):
        a,b=pts[i],pts[i+1]; dx,dy=b[0]-a[0],b[1]-a[1]; ll=dx*dx+dy*dy
        t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/ll)); q=(a[0]+dx*t,a[1]+dy*t)
        d=math.dist(p,q)
        if d<best[0]:
            side=dx*(p[1]-a[1])-dy*(p[0]-a[0])  # >0 = left of travel
            best=(d,(i+t)*5, d if side>0 else -d)
    return best  # dist, s, signed lateral (left +)
def wpts(nd): return [xy(n) for n in nd if n in nodes]
# multipolygon outers
def relrings(members):
    segs=[wpts(ways[r][0]) for (ty,r,role) in members if ty=='way' and r in ways and role in ('outer','')]
    return [s for s in segs if len(s)>2]
near_cache={}
def corridor(poly, maxd):
    # quick reject using every 4th path point
    for p in poly[::max(1,len(poly)//12)]+[poly[-1]]:
        for q in pts[::8]:
            if abs(p[0]-q[0])<maxd and abs(p[1]-q[1])<maxd: return True
    return False
r1=lambda v: round(v,1)
out={'attribution':'Route geometry © OpenStreetMap contributors, ODbL 1.0. Elevation: EU-DEM v1.0 via opentopodata (Copernicus).',
     'origin':[LAT0,LON0],'length':round(L,1),'path':[[r1(x),r1(y)] for x,y in pts]}
# stations
st=[]
for i,(lat,lon,t) in nodes.items():
    if t.get('railway')=='station':
        d,s,lat_=project(xy(i)); st.append({'name':t['name'],'s':round(s,1),'lat':round(lat_,1),'d':round(d,1)})
st.sort(key=lambda x:x['s']); out['stations']=st
# platforms
pl=[]
for wid,(nd,t) in ways.items():
    if t.get('railway')=='platform' or t.get('public_transport')=='platform' and t.get('train')=='yes':
        p=wpts(nd)
        if not p or not corridor(p,150): continue
        pr=[project(q) for q in p]
        if min(x[0] for x in pr)>40: continue
        pl.append({'ref':t.get('ref'),'name':t.get('name'),'s0':round(min(x[1] for x in pr),1),'s1':round(max(x[1] for x in pr),1),
                   'lat':round(sum(x[2] for x in pr)/len(pr),1),'poly':[[r1(a),r1(b)] for a,b in p]})
out['platforms']=pl
# other rail tracks
tracks=[]
for wid,(nd,t) in ways.items():
    if t.get('railway')!='rail': continue
    p=wpts(nd)
    if len(p)<2 or not corridor(p,200): continue
    tracks.append({'id':wid,'main':wid in set(wl),'bridge':t.get('bridge')=='yes','svc':t.get('service'),'pts':[[r1(a),r1(b)] for a,b in p]})
out['tracks']=tracks
# roads
rd=[]
for wid,(nd,t) in ways.items():
    h=t.get('highway')
    if not h or h in ('footway','path','steps','cycleway','bridleway','track','proposed','construction','platform','corridor'): 
        if h not in ('footway','path','track'): continue
    p=wpts(nd)
    if len(p)<2 or not corridor(p,700): continue
    rd.append({'h':h,'name':t.get('name'),'bridge':t.get('bridge')=='yes','tunnel':t.get('tunnel') in ('yes','culvert'),'layer':int(t.get('layer','0').split(';')[0] or 0) if t.get('layer','0').lstrip('-').split(';')[0].isdigit() else 0,
               'lanes':t.get('lanes'),'pts':[[r1(a),r1(b)] for a,b in p]})
out['roads']=rd
# buildings
bl=[]
for wid,(nd,t) in ways.items():
    if 'building' not in t: continue
    p=wpts(nd)
    if len(p)<4 or not corridor(p,500): continue
    lv=t.get('building:levels'); ht=t.get('height')
    try: ht=float(ht.split()[0]) if ht else None
    except: ht=None
    try: lv=float(lv) if lv else None
    except: lv=None
    bl.append({'t':t['building'],'lv':lv,'h':ht,'name':t.get('name'),'p':[[r1(a),r1(b)] for a,b in p[:-1]]})
for rid,(mem,t) in rels.items():
    if 'building' in t:
        for ring in relrings(mem):
            if corridor(ring,500): bl.append({'t':t['building'],'lv':None,'h':None,'name':t.get('name'),'p':[[r1(a),r1(b)] for a,b in ring[:-1]]})
out['buildings']=bl
# areas
def akind(t):
    if t.get('natural') in ('wood',) or t.get('landuse')=='forest': return 'wood'
    if t.get('natural') in ('scrub','heath'): return 'scrub'
    if t.get('landuse') in ('farmland','meadow') or t.get('natural')=='grassland': return 'field'
    if t.get('landuse') in ('grass','recreation_ground','village_green') or t.get('leisure') in ('park','pitch','golf_course','garden','common'): return 'grass'
    if t.get('landuse') in ('residential',): return 'res'
    if t.get('landuse') in ('retail','commercial','industrial'): return 'urban'
    if t.get('natural')=='water' or t.get('waterway')=='riverbank': return 'water'
    if t.get('amenity')=='parking': return 'parking'
    return None
ar=[]
for wid,(nd,t) in ways.items():
    k=akind(t)
    if not k: continue
    p=wpts(nd)
    if len(p)<4 or not corridor(p,900): continue
    ar.append({'k':k,'p':[[round(a),round(b)] for a,b in p[:-1]]})
for rid,(mem,t) in rels.items():
    k=akind(t)
    if not k: continue
    for ring in relrings(mem):
        if corridor(ring,900): ar.append({'k':k,'p':[[round(a),round(b)] for a,b in ring]})
out['areas']=ar
# tree rows, hedges, waterways
lines=[]
for wid,(nd,t) in ways.items():
    k = 'treerow' if t.get('natural')=='tree_row' else 'hedge' if t.get('barrier')=='hedge' else 'stream' if t.get('waterway') in ('stream','river','ditch') else 'fence' if t.get('barrier') in ('fence','wall') else None
    if not k: continue
    p=wpts(nd)
    if len(p)<2 or not corridor(p,600): continue
    lines.append({'k':k,'pts':[[r1(a),r1(b)] for a,b in p]})
out['lines']=lines
trees=[[r1(x) for x in xy(i)] for i,(lat,lon,t) in nodes.items() if t.get('natural')=='tree']
out['trees']=[p for p in trees if corridor([tuple(p)],400)]
# signals and mileposts on the line
sig=[]
pathset=set(path)
for i,(lat,lon,t) in nodes.items():
    if t.get('railway') in ('signal','milestone','level_crossing','crossing','buffer_stop','switch') and i in pathset:
        d,s,la=project(xy(i)); sig.append({'k':t['railway'],'s':round(s,1),'ref':t.get('ref') or t.get('railway:position'),'tags':{k:v for k,v in t.items() if k.startswith('railway:signal') and 'form' not in k}})
out['railnodes']=sorted(sig,key=lambda x:x['s'])
pickle.dump(out,open('osm/route_noelev.pkl','wb'))
print('L',L,'stations',st)
for k in ('platforms','tracks','roads','buildings','areas','lines','trees','railnodes'): print(k,len(out[k]))
for p in pl: print(p['name'],p['ref'],p['s0'],p['s1'],p['lat'])
