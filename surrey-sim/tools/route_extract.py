import pickle, math, heapq, collections, json, sys
nodes, ways, rels = pickle.load(open('osm/all.pkl','rb'))
LAT0, LON0 = 51.3180, -0.3887
R=6371000.0
def xy(lat,lon): return ((lon-LON0)*math.pi/180*R*math.cos(LAT0*math.pi/180), (lat-LAT0)*math.pi/180*R)
adj=collections.defaultdict(list)
for wid,(nd,t) in ways.items():
    if t.get('railway')!='rail' or t.get('service') in ('crossover','yard','siding'): continue
    for a,b in zip(nd,nd[1:]):
        if a in nodes and b in nodes:
            pa,pb=xy(*nodes[a][:2]),xy(*nodes[b][:2]); d=math.dist(pa,pb)
            pd=t.get('railway:preferred_direction'); pen=1 if t.get('name') else 25
            if pd!='backward': adj[a].append((b,d*pen,wid))
            if pd!='forward': adj[b].append((a,d*pen,wid))
def nearest(lat,lon):
    p=xy(lat,lon); return min(adj, key=lambda n: math.dist(xy(*nodes[n][:2]),p))
st={t.get('name'):(lat,lon) for i,(lat,lon,t) in nodes.items() if t.get('railway')=='station'}
DEST=sys.argv[1] if len(sys.argv)>1 else 'Wimbledon'
cs=xy(*st["Cobham & Stoke d'Abernon"]); ss=xy(*st[DEST])
srcs=[n for n in adj if math.dist(xy(*nodes[n][:2]),cs)<35]
dist={n:0 for n in srcs}; prev={}; pq=[(0,n) for n in srcs]; heapq.heapify(pq); dst=None
while pq:
    d,u=heapq.heappop(pq)
    if d>dist[u]: continue
    if math.dist(xy(*nodes[u][:2]),ss)<70: dst=u; break
    for v,w,wid in adj[u]:
        if d+w<dist.get(v,1e18): dist[v]=d+w; prev[v]=(u,wid); heapq.heappush(pq,(d+w,v))
path=[dst]; wl=[]
while path[-1] in prev: u,wid=prev[path[-1]]; path.append(u); wl.append(wid)
src=path[-1]
path.reverse(); wl.reverse()
print('length', dist[dst], 'nodes', len(path))
seen=[]
for w in wl:
    if not seen or seen[-1]!=w: seen.append(w)
for w in seen:
    t=ways[w][1]; print(w, {k:t[k] for k in t if k in ('name','bridge','tunnel','cutting','embankment','layer','maxspeed','electrified','railway:track_ref','gauge','ref')})
pickle.dump((path,wl),open('osm/path.pkl','wb'))
# extend both ends along the straightest continuation
def extend(path, back, length):
    seq=list(reversed(path)) if back else list(path)
    tot=0; vis=set(seq)
    while tot<length:
        u=seq[-1]; pu=xy(*nodes[u][:2]); pp=xy(*nodes[seq[-2]][:2])
        hx,hy=pu[0]-pp[0],pu[1]-pp[1]; hl=math.hypot(hx,hy) or 1
        best=None
        for v,w,wid in adj[u]:
            if v in vis: continue
            pv=xy(*nodes[v][:2]); c=((pv[0]-pu[0])*hx+(pv[1]-pu[1])*hy)/(hl*max(w,1e-6))
            if best is None or c>best[0]: best=(c,v,w)
        if not best or best[0]<0.8: break
        seq.append(best[1]); vis.add(best[1]); tot+=best[2]
    print('extended', back, tot)
    return list(reversed(seq)) if back else seq
path=extend(path,True,600); path=extend(path,False,600)
pickle.dump((path,wl),open('osm/path.pkl','wb'))
