import json, math, bisect, collections
r=json.load(open('route.json'))
pts=r['path']; N=len(pts); dem=r['demZ']
T=r['terrain']; G,x0,y0,nx,ny=T['G'],T['x0'],T['y0'],T['nx'],T['ny']; TH=T['h']
def H(x,y):
    i=(x-x0)/G; j=(y-y0)/G; i0=int(i); j0=int(j); fx=i-i0; fy=j-j0; acc=0; w=0
    if i0<0 or j0<0 or i0>=nx-1 or j0>=ny-1: return None
    for a,b,wt in ((0,0,(1-fx)*(1-fy)),(0,1,fx*(1-fy)),(1,0,(1-fx)*fy),(1,1,fx*fy)):
        v=TH[(j0+a)*nx+i0+b]
        if v>-9000: acc+=v/10*wt; w+=wt
    return acc/w if w else None
def smooth(a,w):
    n=len(a); c=[0]
    for v in a: c.append(c[-1]+v)
    return [(c[min(n,i+w+1)]-c[max(0,i-w)])/(min(n,i+w+1)-max(0,i-w)) for i in range(n)]
base=smooth(smooth(dem,50),50)
lo=[-1e9]*N; hi=[1e9]*N; eq={}
def band(s,rad,l=None,h=None):
    for k in range(max(0,int((s-rad)/5)),min(N,int((s+rad)/5)+1)):
        if l is not None: lo[k]=max(lo[k],l)
        if h is not None: hi[k]=min(hi[k],h)
for c in r['crossings']:
    k=int(c['s']/5); g=base[k]
    if c['kind']=='under' and c['h']!='footway': band(c['s'],12,l=g+3.2)
    if c['kind']=='over' and c['h'] in ('trunk','primary','secondary','tertiary','residential','unclassified'): band(c['s'],12,h=g-3.8)
    if c['kind']=='over' and c['h']=='footway': band(c['s'],6,h=g-1.5)
    if c['kind']=='level': band(c['s'],25,l=g-0.2,h=g+0.4)
# junction: our line dives under the main line (~8890) and the Hampton Court flyover (~9505)
band(8890,25,h=base[int(8890/5)]-3.6)
sts=r['stationInfo']
flat=[]
for st in sts:
    ps=[p for p in r['platforms'] if p['s0']-30<(st['s0']+st['s1'])/2<p['s1']+30]
    flat.append((min(p['s0'] for p in ps)-30, max(p['s1'] for p in ps)+30))
z=list(base)
GR=0.0135*5
for it in range(400):
    for (a,b) in flat:
        k0,k1=int(a/5),min(N-1,int(b/5)); m=sum(z[k0:k1+1])/(k1-k0+1)
        for k in range(k0,k1+1): z[k]=m
    z=[min(max(v,lo[k]),hi[k]) for k,v in enumerate(z)]
    if it<399: z=[0.75*a+0.25*b for a,b in zip(smooth(z,16),[0.96*zz+0.04*bb for zz,bb in zip(z,base)])]
# grade limit (respect fixed flats loosely)
for p in range(4):
    for k in range(1,N): z[k]=max(min(z[k],z[k-1]+GR),z[k-1]-GR)
    for k in range(N-2,-1,-1): z[k]=max(min(z[k],z[k+1]+GR),z[k+1]-GR)
viol=[(k*5,round(lo[k]-z[k],2)) for k in range(N) if z[k]<lo[k]-0.05]+[(k*5,round(z[k]-hi[k],2)) for k in range(N) if z[k]>hi[k]+0.05]
print('violations',viol[:20])
gr=[ (z[k+1]-z[k])/5 for k in range(N-1)]
print('max grade', max(abs(g) for g in gr))
for k in range(0,N,40): print(k*5, round(base[k],1), round(z[k],1), end=' | ')
print()
r['railZ']=[round(v,2) for v in z]
# speed: OSM tags; untagged up NGL = 70 (down line tag); junction turnout limit inferred 30 from the down line
spd=[]
for a,b,v in r['speed']: pass
osm_spd=r['speed']
r['speed']=[[0,9360,70],[9360,9640,30],[9640,10980,85],[10980,12300,80]]
# beyond Surbiton: OSM maxspeed tags on the up line (South West Main Line)
for a,b,v in osm_spd:
    if b>12300 and v: r['speed'].append([max(a,12300),b,v])
print('speed',r['speed'])
# ---- other track heights: graph relaxation over track nodes
def proj(p,hint=None):
    best=(1e18,0,0)
    lo_,hi_=0,N-1
    for i in range(lo_,hi_):
        a,b=pts[i],pts[i+1]
        if abs(a[0]-p[0])>80 or abs(a[1]-p[1])>80: continue
        dx,dy=b[0]-a[0],b[1]-a[1]; ll=dx*dx+dy*dy
        t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/ll)); q=(a[0]+dx*t,a[1]+dy*t); d=math.dist(p,q)
        if d<best[0]: best=(d,(i+t)*5,(dx*(p[1]-a[1])-dy*(p[0]-a[0]))/math.sqrt(ll))
    return best
def zAt(s): k=max(0,min(N-2,int(s/5))); t=s/5-k; return z[k]*(1-t)+z[k+1]*t
key=lambda p:(round(p[0],1),round(p[1],1))
nb=collections.defaultdict(set); fixed={}; pos={}
for t in r['tracks']:
    P=t['pts']
    for a,b in zip(P,P[1:]): nb[key(a)].add(key(b)); nb[key(b)].add(key(a))
    for p in P: pos[key(p)]=p
def segx(a,b,c,d):
    cr=lambda o,p,q:(p[0]-o[0])*(q[1]-o[1])-(p[1]-o[1])*(q[0]-o[0])
    d1,d2,d3,d4=cr(c,d,a),cr(c,d,b),cr(a,b,c),cr(a,b,d)
    return (d1>0)!=(d2>0) and (d3>0)!=(d4>0)
for t in r['tracks']:
    P=t['pts']
    if t['main']:
        for p in P: d,s,l=proj(p); fixed[key(p)]=zAt(s)
        continue
    for i,p in enumerate(P):
        d,s,l=proj(p)
        if d<16 and not t['bridge']:
            # parallel check
            q=P[i+1] if i+1<len(P) else P[i-1]; k=int(s/5); k=min(N-2,k)
            dv=(pts[k+1][0]-pts[k][0],pts[k+1][1]-pts[k][1]); tv=(q[0]-p[0],q[1]-p[1])
            c=abs(dv[0]*tv[0]+dv[1]*tv[1])/(math.hypot(*dv)*math.hypot(*tv)+1e-9)
            if c>0.97: fixed[key(p)]=zAt(s)
    if t['bridge']:
        for a,b in zip(P,P[1:]):
            for k in range(N-1):
                if abs(pts[k][0]-a[0])<300 and abs(pts[k][1]-a[1])<300 and segx(pts[k],pts[k+1],a,b):
                    for p in P: fixed[key(p)]=zAt(k*5)+6.9
zt={k:(fixed[k] if k in fixed else (H(*pos[k]) or 15)) for k in pos}
for it in range(800):
    for k in pos:
        if k in fixed or not nb[k]: continue
        zt[k]=0.97*sum(zt[n] for n in nb[k])/len(nb[k])+0.03*((H(*pos[k]) or zt[k]))
for t in r['tracks']: t['z']=[round(zt[key(p)],2) for p in t['pts']]
json.dump(r,open('route.json','w'),separators=(',',':'))
print('fixed',len(fixed),'nodes',len(pos))
for t in r['tracks']:
    if t['id'] in (27715079,136720596,188905924,26812723): print(t['id'],t['z'])
