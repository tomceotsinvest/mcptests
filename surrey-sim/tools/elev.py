import pickle, math, json, time, urllib.request, sys
out=pickle.load(open('osm/route_noelev.pkl','rb'))
LAT0,LON0=out['origin']; R=6371000.0
KX=math.pi/180*R*math.cos(LAT0*math.pi/180); KY=math.pi/180*R
pts=out['path']
xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
G=40; M=720
x0=math.floor((min(xs)-M)/G)*G; y0=math.floor((min(ys)-M)/G)*G
nx=int((max(xs)+M-x0)//G)+1; ny=int((max(ys)+M-y0)//G)+1
sub=pts[::4]
need=[]
for j in range(ny):
    for i in range(nx):
        x,y=x0+i*G,y0+j*G
        if any(abs(x-p[0])<M and abs(y-p[1])<M and math.hypot(x-p[0],y-p[1])<M for p in sub): need.append((i,j))
cl=[(k, pts[k]) for k in range(0,len(pts),5)]
print('grid',nx,ny,'need',len(need),'centre',len(cl)); sys.stdout.flush()
qs=[('g',ij,(x0+ij[0]*G, y0+ij[1]*G)) for ij in need]+[('c',k,p) for k,p in cl]
res={}
# reuse samples from an earlier run when the grid origin is unchanged (centre-line keys are path indices: valid while the path prefix is identical)
import os
if os.path.exists('osm/elev.pkl'):
    old=pickle.load(open('osm/elev.pkl','rb'))
    if (old['x0'],old['y0'],old['G'])==(x0,y0,G):
        for (kind,key),v in old['res'].items():
            if kind=='g' and key[0]<nx and key[1]<ny: res[(kind,key)]=v
            if kind=='c' and key<int(os.environ.get('KEEP_C','0')): res[(kind,key)]=v
qs=[q for q in qs if (q[0],q[1]) not in res]
print('to fetch',len(qs)); sys.stdout.flush()
for b in range(0,len(qs),100):
    batch=qs[b:b+100]
    loc='|'.join(f"{LAT0+p[1]/KY:.6f},{LON0+p[0]/KX:.6f}" for _,_,p in batch)
    for attempt in range(5):
        try:
            req=urllib.request.Request('https://api.opentopodata.org/v1/eudem25m', data=json.dumps({'locations':loc}).encode(), headers={'User-Agent':'route-geometry-research/0.1','Content-Type':'application/json'})
            r=json.load(urllib.request.urlopen(req, timeout=60)); break
        except Exception as e:
            print('retry',b,e); time.sleep(3+attempt*3)
    for (kind,key,_),rr in zip(batch,r['results']): res[(kind,key)]=rr['elevation']
    time.sleep(1.1)
    if b%1000==0: print(b,len(qs)); sys.stdout.flush()
pickle.dump({'G':G,'x0':x0,'y0':y0,'nx':nx,'ny':ny,'res':res},open('osm/elev.pkl','wb'))
print('done')
