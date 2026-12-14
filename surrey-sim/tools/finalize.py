import pickle, math, json, bisect
nodes, ways, rels = pickle.load(open('osm/all.pkl','rb'))
path, wl = pickle.load(open('osm/path.pkl','rb'))
out=pickle.load(open('osm/route_noelev.pkl','rb'))
E=pickle.load(open('osm/elev.pkl','rb'))
LAT0,LON0=out['origin']; R=6371000.0
KX=math.pi/180*R*math.cos(LAT0*math.pi/180); KY=math.pi/180*R
xy=lambda n:((nodes[n][1]-LON0)*KX,(nodes[n][0]-LAT0)*KY)
P=[xy(n) for n in path]; S=[0]
for a,b in zip(P,P[1:]): S.append(S[-1]+math.dist(a,b))
# way per original edge
edge_way=[]
for a,b in zip(path,path[1:]):
    w=None
    for wid,(nd,t) in ways.items():
        if t.get('railway')!='rail': continue
        if a in nd and b in nd and abs(nd.index(a)-nd.index(b))==1: w=wid; break
    edge_way.append(w)
def way_at(s):
    i=max(0,min(len(edge_way)-1,bisect.bisect_right(S,s)-1)); return edge_way[i]
pts=out['path']; N=len(pts); L=out['length']
# --- speed limit & bridges along our line
def mph(t):
    v=t.get('maxspeed','');
    try: return int(v.split()[0])
    except: return None
spd=[];brg=[];tun=[]
for k in range(N):
    w=way_at(k*5); t=ways[w][1] if w else {}
    spd.append(mph(t)); brg.append(t.get('bridge')=='yes'); tun.append(t.get('tunnel') in ('yes','building_passage') or t.get('covered')=='yes')
# fill missing speeds with nearest known
last=None
for k in range(N):
    if spd[k] is None: spd[k]=last
    else: last=spd[k]
nxt=None
for k in range(N-1,-1,-1):
    if spd[k] is None: spd[k]=nxt
    else: nxt=spd[k]
def ranges(arr):
    r=[];cur=None
    for k,v in enumerate(arr):
        if cur and cur[2]==v: cur[1]=k*5
        else:
            cur=[k*5,k*5,v]; r.append(cur)
    return r
out['speed']=[[a,b+5,v] for a,b,v in ranges(spd)]
out['railBridges']=[[a-2,b+7] for a,b,v in ranges(brg) if v]
out['railTunnels']=[[a,b+5] for a,b,v in ranges(tun) if v]
# --- elevation grid
G,x0,y0,nx,ny=E['G'],E['x0'],E['y0'],E['nx'],E['ny']
grid=[-9999]*(nx*ny)
for (kind,key),v in E['res'].items():
    if kind=='g' and v is not None: grid[key[1]*nx+key[0]]=round(v*10)
cent=sorted((key*5,v) for (kind,key),v in E['res'].items() if kind=='c' and v is not None)
out['terrain']={'G':G,'x0':x0,'y0':y0,'nx':nx,'ny':ny,'h':grid}
# --- rail profile: smooth DEM centreline, flatten stations, limit grade
cs=[c[0] for c in cent]; cv=[c[1] for c in cent]
def interp(s):
    i=max(1,min(len(cs)-1,bisect.bisect_left(cs,s))); t=(s-cs[i-1])/(cs[i]-cs[i-1]); return cv[i-1]+(cv[i]-cv[i-1])*t
raw=[interp(k*5) for k in range(N)]
def smooth(a,w):
    n=len(a); o=[]
    for i in range(n):
        lo,hi=max(0,i-w),min(n,i+w+1); o.append(sum(a[lo:hi])/(hi-lo))
    return o
z=smooth(smooth(raw,60),60)   # ~600 m window twice
# stations flat
sts=out['stations']
for p in out['platforms']:
    pass
plats={}
for st in sts:
    ps=[p for p in out['platforms'] if p['s0']-30<st['s']<p['s1']+30]
    s0=min(p['s0'] for p in ps); s1=max(p['s1'] for p in ps); plats[st['name']]=(s0,s1)
    k0,k1=int((s0-40)/5),int((s1+40)/5)
    k0=max(0,k0);k1=min(N-1,k1); m=sum(z[k0:k1+1])/(k1-k0+1)
    for k in range(k0,k1+1): z[k]=m
z=smooth(z,25)
# grade limit 1.4%
for it in range(3):
    for k in range(1,N): z[k]=max(min(z[k],z[k-1]+0.07),z[k-1]-0.07)
    for k in range(N-2,-1,-1): z[k]=max(min(z[k],z[k+1]+0.07),z[k+1]-0.07)
out['railZ']=[round(v,2) for v in z]
out['demZ']=[round(v,1) for v in raw]
# --- stations: our platform (closest edge), stop marker
STN=[]
for st in sts:
    ps=[p for p in out['platforms'] if p['s0']-30<st['s']<p['s1']+30]
    # our platform: the polygon whose nearest point is closest to our track
    def edge(p):
        best=1e9
        for q in p['poly']:
            # lateral via projection on path near
            pass
        return abs(p['lat'])
    mine=min(ps,key=lambda p:abs(p['lat']))
    side='L' if mine['lat']>0 else 'R'
    STN.append({'name':st['name'],'s0':mine['s0'],'s1':mine['s1'],'side':side,'stop':round(mine['s1']-8,1)})
out['stationInfo']=STN
# --- crossings with our path
def seg_x(a,b,c,d):
    def cr(o,p,q): return (p[0]-o[0])*(q[1]-o[1])-(p[1]-o[1])*(q[0]-o[0])
    d1,d2,d3,d4=cr(c,d,a),cr(c,d,b),cr(a,b,c),cr(a,b,d)
    if (d1>0)!=(d2>0) and (d3>0)!=(d4>0):
        t=d1/(d1-d2); return t
    return None
cross=[]
for r in out['roads']:
    for i in range(len(r['pts'])-1):
        a,b=r['pts'][i],r['pts'][i+1]
        for k in range(N-1):
            if abs(pts[k][0]-a[0])>200 or abs(pts[k][1]-a[1])>200: continue
            t=seg_x(pts[k],pts[k+1],a,b)
            if t is not None:
                s=(k+t)*5; ang=math.degrees(math.atan2(b[1]-a[1],b[0]-a[0])-math.atan2(pts[k+1][1]-pts[k][1],pts[k+1][0]-pts[k][0]))
                kind='over' if (r['bridge'] or r['layer']>0 or any(a0<=s<=b0 for a0,b0 in out['railTunnels'])) else 'under' if any(a0<=s<=b0 for a0,b0 in out['railBridges']) or r['tunnel'] or r['layer']<0 else 'level'
                cross.append({'s':round(s,1),'h':r['h'],'name':r['name'],'kind':kind,'ang':round(ang%180,1)})
cross.sort(key=lambda c:c['s'])
out['crossings']=cross
json.dump(out,open('route.json','w'),separators=(',',':'))
import os; print('size',os.path.getsize('route.json'))
print('speed',out['speed']); print('bridges',out['railBridges']); print('stations',STN)
for c in cross: print(c)
print('z range',min(z),max(z),'raw',min(raw),max(raw))
