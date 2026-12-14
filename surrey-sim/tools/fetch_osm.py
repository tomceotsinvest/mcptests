import math, os, time, urllib.request, sys
# approximate station chain (lat, lon) used only to choose which tiles to download
chain = [(51.3180,-0.3887),(51.3364,-0.3626),(51.3612,-0.3482),(51.3750,-0.3404),(51.3888,-0.3218),(51.3925,-0.3041),
         (51.3988,-0.2808),(51.4040,-0.2558),(51.4092,-0.2302),(51.4214,-0.2064),(51.4240,-0.1990)]
DLAT, DLON = 0.006, 0.009
out = sys.argv[1]; buf = float(sys.argv[2]) if len(sys.argv) > 2 else 700
def dist_m(lat, lon, a, b):
    k = 111320; kx = k*math.cos(math.radians(51.35))
    px, py = lon*kx, lat*k; ax, ay = a[1]*kx, a[0]*k; bx, by = b[1]*kx, b[0]*k
    dx, dy = bx-ax, by-ay; t = max(0, min(1, ((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy)))
    return math.hypot(px-ax-t*dx, py-ay-t*dy)
n = 0
lat = 51.310
while lat < 51.436:
    lon = -0.398
    while lon < -0.185:
        c = (lat+DLAT/2, lon+DLON/2)
        if min(dist_m(c[0], c[1], chain[i], chain[i+1]) for i in range(len(chain)-1)) < buf:
            fn = f"{out}/{lat:.3f}_{lon:.3f}.xml"
            if not os.path.exists(fn) or os.path.getsize(fn) < 200:
                url = f"https://api.openstreetmap.org/api/0.6/map?bbox={lon:.4f},{lat:.4f},{lon+DLON:.4f},{lat+DLAT:.4f}"
                req = urllib.request.Request(url, headers={'User-Agent': 'route-geometry-research/0.1'})
                for attempt in range(3):
                    try:
                        data = urllib.request.urlopen(req, timeout=90).read(); open(fn, 'wb').write(data); break
                    except Exception as e:
                        print('retry', fn, e); time.sleep(3)
                time.sleep(1)
            n += 1
        lon += DLON
    lat += DLAT
print('tiles', n)
