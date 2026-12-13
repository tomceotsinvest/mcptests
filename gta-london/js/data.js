'use strict';
// ===== GTA LONDON — geographic & game data =====
// One world scale everywhere: 8 world px = 1 metre (see tools/build_world.py). Map: central London, 51.4915–51.5370 N, 0.1610 W–0.0715 W.
const G = window.G = { W: 49664, H: 40448, CS: 16, PXM: 8, S: {} };
G.LON0 = -0.1610; G.LAT0 = 51.5370; G.KX = 8 * 111320 * Math.cos(51.514 * Math.PI / 180); G.KY = 8 * 111250;
G.ll = (la, lo) => [(lo - G.LON0) * G.KX, (G.LAT0 - la) * G.KY];
G.toLL = (x, y) => [G.LAT0 - y / G.KY, G.LON0 + x / G.KX];
G.m = v => v * 8;
G.rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
G.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
G.lerp = (a, b, t) => a + (b - a) * t;
G.dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
G.angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
G.DIST = [ // name, lat, lon, style, ped density, traffic density
 ['Westminster',51.4990,-0.1320,'gov',.9,.9],['Whitehall',51.5050,-0.1265,'gov',1.1,1],['Trafalgar Square',51.5080,-0.1285,'gov',1.5,1],['St James\'s',51.5055,-0.1370,'mayfair',.8,.8],
 ['Mayfair',51.5100,-0.1480,'mayfair',.8,.8],['Marylebone',51.5195,-0.1520,'mayfair',.8,.8],['Oxford Street',51.5155,-0.1440,'oxford',1.6,1],['Fitzrovia',51.5195,-0.1370,'bloom',.9,.7],
 ['Soho',51.5133,-0.1342,'soho',1.5,.7],['Covent Garden',51.5118,-0.1235,'soho',1.5,.7],['Bloomsbury',51.5215,-0.1260,'bloom',.9,.7],['King\'s Cross',51.5310,-0.1230,'rail',1.1,.9],
 ['Euston',51.5270,-0.1340,'bloom',1,.9],['Somers Town',51.5330,-0.1330,'brick',.6,.6],['Regent\'s Park',51.5265,-0.1500,'mayfair',.6,.6],['Clerkenwell',51.5240,-0.1060,'ware',.9,.7],
 ['Angel',51.5320,-0.1060,'brick',1,.8],['Holborn',51.5175,-0.1140,'stone',1,.9],['Fleet Street',51.5140,-0.1060,'stone',1,.9],['City of London',51.5135,-0.0900,'city',1.2,.9],
 ['Barbican',51.5200,-0.0950,'city',.8,.7],['Shoreditch',51.5245,-0.0790,'ware',1.2,.7],['Aldgate',51.5140,-0.0760,'city',1,.9],['Tower Hill',51.5090,-0.0770,'stone',1.1,.8],
 ['Southwark',51.5040,-0.0960,'south',1,.8],['London Bridge',51.5045,-0.0850,'south',1.2,.9],['South Bank',51.5060,-0.1130,'south',1.3,.7],['Waterloo',51.5010,-0.1100,'south',1.1,.9],
 ['Lambeth',51.4960,-0.1170,'south',.8,.8],['Elephant & Castle',51.4945,-0.1000,'south',1,1],['Borough',51.5000,-0.0930,'brick',.9,.8],['Bermondsey',51.4990,-0.0790,'brick',.7,.7],
 ['Victoria',51.4965,-0.1430,'stucco',1.2,1],['Belgravia',51.4975,-0.1540,'stucco',.6,.7],['Pimlico',51.4925,-0.1400,'stucco',.6,.6],['Knightsbridge',51.5010,-0.1580,'stucco',.9,.9],
 ['Hoxton',51.5300,-0.0820,'brick',.8,.6]];
G.STY = { // building styles
 gov:{pal:['#b9ae99','#a79d89','#c5bba7','#9d9683'],w:[60,130],d:[50,100],ht:[18,48],roof:'flat',k:'office:5,museum:1,bank:1,hotel:2,rest:2,cafe:3,conv:1,plain:5'},
 mayfair:{pal:['#ddd5c0','#d3cab4','#e6dfcc','#cdc3ab'],w:[40,70],d:[50,80],ht:[16,34],roof:'hip',k:'hotel:4,bank:2,rest:4,shop:5,cafe:2,gym:1,flats:4,plain:4'},
 soho:{pal:['#9b5b4b','#a2684f','#7f6b5d','#b07a5f','#6f5b67'],w:[30,56],d:[40,64],ht:[14,30],roof:'gable',k:'rest:7,cafe:5,shop:3,conv:2,cinema:0,flats:2,plain:3'},
 oxford:{pal:['#cfc7b4','#bfb7a5','#d9d2c0','#aaa391'],w:[70,150],d:[60,90],ht:[22,46],roof:'flat',k:'shop:10,super:1,bank:1,cafe:3,rest:2,mall:0,plain:2'},
 stone:{pal:['#b4ad9d','#a5a091','#c0b9a8'],w:[50,100],d:[50,90],ht:[18,40],roof:'flat',k:'office:5,bank:2,rest:2,cafe:3,hotel:1,library:0,plain:4'},
 bloom:{pal:['#a05a44','#946048','#b57257','#7f5242'],w:[34,60],d:[44,70],ht:[16,30],roof:'gable',k:'hotel:3,flats:3,cafe:3,rest:2,museum:0,shop:2,plain:6'},
 city:{pal:['#7d93a5','#6c8398','#8aa1b3','#b3ad9f','#9aa5ad'],w:[50,110],d:[50,100],ht:[30,90],roof:'flat',k:'office:9,bank:4,rest:3,cafe:4,hotel:1,conv:1,plain:2'},
 south:{pal:['#9b9c99','#8c8d8b','#a8a9a5','#7a8a96'],w:[60,130],d:[50,100],ht:[20,50],roof:'flat',k:'office:3,rest:4,cafe:3,super:2,hotel:2,gym:1,flats:3,plain:3'},
 brick:{pal:['#8f4c3c','#9b5743','#804537','#a5614a','#7a4a40','#8f4c3c','#a5614a','#d8cfc0','#c9bda8','#8d8f94','#b9a78f','#7f6a55'],w:[28,46],d:[44,64],ht:[12,22],roof:'gable',k:'conv:2,cafe:2,rest:2,shop:1,super:1,flats:2,plain:12'},
 stucco:{pal:['#e8e0d0','#dad0be','#e8cfc8','#d2dde4','#e4e7c8'],w:[30,50],d:[48,70],ht:[16,30],roof:'gable',k:'flats:5,hotel:2,cafe:3,rest:2,shop:2,gym:0,plain:7'},
 pastel:{pal:['#f0b8c0','#a9d1e6','#f2e2a0','#b6dfc0','#e8c0e8','#f4c8a0'],w:[26,40],d:[48,66],ht:[14,24],roof:'gable',k:'cafe:4,shop:4,rest:3,flats:3,conv:1,plain:7'},
 camden:{pal:['#9b4f46','#5a7a8a','#8a5a8e','#c28a3c','#4e8a6a','#b4574a'],w:[30,56],d:[44,66],ht:[12,24],roof:'flat',k:'shop:5,cafe:4,rest:6,gym:1,conv:2,plain:4'},
 rail:{pal:['#7a6a60','#8b7466','#6e7882','#9a8e80'],w:[60,120],d:[50,100],ht:[18,44],roof:'flat',k:'office:4,hotel:2,rest:3,cafe:3,warehouse:2,gym:1,plain:3'},
 ware:{pal:['#6e4b3e','#5b4b45','#7b5747','#4f4c54','#85604d','#8d8f94','#7a6a5a'],w:[50,100],d:[50,90],ht:[14,26],roof:'flat',k:'warehouse:4,cafe:3,rest:3,shop:2,gym:1,flats:2,plain:4'},
 dock:{pal:['#7d97ab','#8da6b6','#a0b4c2','#6b8498','#a39a8a','#8e5a46','#9b9c99'],w:[60,120],d:[60,110],ht:[26,70],roof:'flat',k:'office:8,bank:3,rest:3,cafe:3,super:1,hotel:1,plain:2'}};
G.NAMES = {
 cafe:['Crumb & Kettle','The Daily Grind','Bean Counter','Flat White Co.','Tea & Sympathy','The Biscuit Tin','Morning Glory','Kettle Black','Steam & Scone','Little Brew'],
 rest:['The Copper Pot','Albion Kitchen','Spice Route','Little Lisbon','Dragon Gate','Casa Nova','The Red Lion','Crown & Anchor','Fish & Chips Co.','Trattoria Rosa','Brick Lane Curry','The Fox & Hound','Noodle Bar 9'],
 conv:['Corner Stop','Patel & Sons','Late Late','Hartley\'s','Metro Mart','24/7 Express','Quick Stop'],super:['FreshWay','Tomlin\'s','GreenBasket','SaveMore','Marlowe\'s Market'],
 shop:['Threads','Savile & Co','Denim Lab','Mod Squad','Boutique Nine','Tailor & Cut','Footloose','Kingfisher Clothing','Velvet Rope'],
 bank:['Northgate Bank','Thames & Co.','Crown Savings','Union Trust'],hotel:['The Albion Hotel','Grand Meridian','Hotel Regent','The Foxglove','Savoy Row Hotel','Pembroke Suites'],
 office:['Hale & Ward','Brightwater Ltd','Meridian Group','Corvid Media','Ashdown LLP','Kestrel Capital'],flats:['Apartments','Residences','Mansions','Court','House'],
 cinema:['Odeon Royale','The Regal','Picturehouse','Star Screen'],hospital:['St Thomas\' Infirmary','Royal City Hospital','Kensington General','Whitechapel Hospital'],
 police:['Police Station'],fire:['Fire Station'],museum:['Museum of London Life','Natural Wonders Museum','Albertine Museum','British Antiquities'],library:['Public Library','Reading Rooms'],
 gym:['IronWorks Gym','FitHouse','Pump Room','Body & Soul'],dealer:['Prestige Motors','Thames Autos','Vauxhall Wheels'],warehouse:['Depot','Storage Co.','Freight House','Cargo Yard'],
 mall:['Westgate Centre','Oxford Arcade','Stratford Mall'],garage:['Car Park','Multi-Storey Parking','Q-Park']};
G.KIND_LABEL = {cafe:'Café',rest:'Restaurant',conv:'Convenience',super:'Supermarket',shop:'Clothing',bank:'Bank',hotel:'Hotel',office:'Offices',flats:'Apartments',cinema:'Cinema',hospital:'Hospital',police:'Police Station',fire:'Fire Station',museum:'Museum',library:'Library',gym:'Gym',dealer:'Car Dealership',warehouse:'Warehouse',mall:'Shopping Centre',garage:'Parking Garage',station:'Station'};
// opening hours [open, close] (hours; close>24 wraps)
G.HOURS = {cafe:[6,20],rest:[11,26],conv:[6,26],super:[7,23],shop:[9,19],bank:[9,17],hotel:[0,24],office:[8,18],flats:[0,24],cinema:[11,26],hospital:[0,24],police:[0,24],fire:[0,24],museum:[10,17],library:[9,18],gym:[6,22],dealer:[9,19],warehouse:[7,19],mall:[9,22],garage:[0,24]};
// specials guaranteed: kind, lat, lon (real locations inside the map)
G.SPECIALS = [['hospital',51.4985,-0.1180],['hospital',51.5246,-0.1357],['hospital',51.5030,-0.0870],['hospital',51.5175,-0.1000],
 ['police',51.5100,-0.1262],['police',51.5112,-0.1400],['police',51.5160,-0.0800],['police',51.5000,-0.1000],['police',51.4980,-0.1510],
 ['fire',51.5290,-0.1330],['fire',51.5020,-0.0960],['fire',51.5130,-0.1320],['fire',51.5100,-0.0920],['cinema',51.5106,-0.1300],['cinema',51.5050,-0.1135],['cinema',51.5200,-0.0935],
 ['museum',51.5194,-0.1270],['museum',51.5076,-0.0994],['library',51.5300,-0.1275],['library',51.5155,-0.0920],['gym',51.5100,-0.1330],['gym',51.5240,-0.0790],['gym',51.5010,-0.1060],
 ['dealer',51.5085,-0.1510],['dealer',51.4950,-0.1080],['mall',51.5160,-0.1430],['mall',51.5050,-0.0855],['garage',51.5138,-0.1318],['garage',51.4990,-0.1285],['garage',51.5300,-0.1200],['garage',51.5130,-0.0880],['garage',51.4990,-0.1080],
 ['bank',51.5140,-0.0885],['bank',51.5100,-0.1455],['bank',51.5170,-0.1130],['super',51.5160,-0.1260],['super',51.5030,-0.1110],['super',51.5190,-0.0850],['super',51.4960,-0.1420],
 ['warehouse',51.5255,-0.0770],['warehouse',51.4995,-0.0800],['warehouse',51.5300,-0.1150],['hotel',51.5070,-0.1415],['hotel',51.4990,-0.1330],['hotel',51.5105,-0.1205]];
// ownable properties (kind, lat, lon, name, price, rentPerHour)
G.PROPS = [['flats',51.5222,-0.1200,'Bloomsbury Flat',3500,0],['flats',51.5130,-0.1340,'Soho Loft',6500,0],['flats',51.5065,-0.1100,'South Bank Penthouse',12000,0],['flats',51.5250,-0.0800,'Shoreditch Studio',2200,0],
 ['cafe',51.5125,-0.1230,'Covent Garden Café (business)',8000,28],['conv',51.4995,-0.1125,'Lower Marsh Corner Shop (business)',6000,22],['gym',51.5235,-0.0795,'Shoreditch Gym (business)',14000,48]];
G.RABT = [['Trafalgar Square',51.5080,-0.1281,50],['Piccadilly Circus',51.5100,-0.1347,36],['Hyde Park Corner',51.5027,-0.1515,56],['Parliament Square',51.5006,-0.1272,40],
 ['Elephant & Castle',51.4945,-0.1005,50],['Victoria Memorial',51.5019,-0.1406,34],['Marble Arch',51.5131,-0.1590,30]];
// Landmarks: real positions. fp: match the OSM building footprint nearest ll (optionally by name); h: height (m) for perspective/shadows; dyn: drawn with perspective each frame
G.LM = [
 {id:'parl',n:'Palace of Westminster',ll:[51.4995,-0.1248],fp:'Palace of Westminster',h:30,roof:'gothic'},
 {id:'bigben',n:'Elizabeth Tower (Big Ben)',ll:[51.50073,-0.12459],h:96,dyn:'clock'},
 {id:'abbey',n:'Westminster Abbey',ll:[51.49929,-0.12731],fp:'Westminster Abbey',h:30,roof:'abbey'},
 {id:'bpal',n:'Buckingham Palace',ll:[51.50140,-0.14190],fp:'Buckingham Palace',h:24,roof:'palace'},
 {id:'eye',n:'London Eye',ll:[51.50330,-0.11960],h:135,dyn:'eye'},
 {id:'nelson',n:'Nelson\'s Column',ll:[51.50775,-0.12800],h:52,dyn:'column'},
 {id:'monument',n:'The Monument',ll:[51.51012,-0.08594],h:62,dyn:'column'},
 {id:'natgal',n:'National Gallery',ll:[51.50890,-0.12830],fp:'National Gallery',h:22,roof:'gallery'},
 {id:'stp',n:'St Paul\'s Cathedral',ll:[51.51380,-0.09840],fp:'St Paul\'s Cathedral',h:111,roof:'dome'},
 {id:'shard',n:'The Shard',ll:[51.50450,-0.08650],h:310,dyn:'shard'},
 {id:'gh',n:'The Gherkin',ll:[51.51445,-0.08030],h:180,dyn:'gherkin'},
 {id:'bt',n:'BT Tower',ll:[51.52150,-0.13890],h:177,dyn:'bt'},
 {id:'tol',n:'Tower of London',ll:[51.50810,-0.07600],fp:'White Tower',h:27,roof:'keep'},
 {id:'tbr',n:'Tower Bridge',ll:[51.50550,-0.07540],h:65,dyn:'towerbridge'},
 {id:'bm',n:'British Museum',ll:[51.51940,-0.12700],fp:'British Museum',h:25,roof:'museum'},
 {id:'tate',n:'Tate Modern',ll:[51.50760,-0.09940],fp:'Tate Modern',h:35,roof:'tate'},
 {id:'stpan',n:'St Pancras International',ll:[51.53100,-0.12600],h:30},
 {id:'traf',n:'Trafalgar Square',ll:[51.5080,-0.1281],rab:1},{id:'picc',n:'Piccadilly Circus',ll:[51.5100,-0.1347],rab:1}];
// Stations and lines come from tools/network.json via js/osm.js (G.OSM.net) — one source for map, signs, displays and the planner.
G.STN = []; G.LINES = [];
// rail speeds in world px/s (8 px = 1 m); accel/decel px/s^2; dwell seconds. Slightly faster than reality for play.
G.MODE = {tube:{k:1,v:230,a:34,d:44,dw:[9,13],cars:7,name:'Underground'},elz:{k:1,v:290,a:30,d:38,dw:[14,20],cars:9,name:'Elizabeth line'},nr:{k:1,v:250,a:22,d:30,dw:[18,26],cars:8,name:'National Rail'},dlr:{k:1,v:200,a:30,d:40,dw:[12,18],cars:3,name:'DLR'}};
// bus routes: number, double-decker?, stop lat/lons (real TfL routes, central sections)
G.BUS = [
 {n:'11',dd:1,s:[[51.5178,-0.0830],[51.5133,-0.0886],[51.5140,-0.0990],[51.5130,-0.1080],[51.5110,-0.1180],[51.5082,-0.1262],[51.5030,-0.1265],[51.4985,-0.1340],[51.4965,-0.1440]]},
 {n:'24',dd:1,s:[[51.5290,-0.1350],[51.5230,-0.1335],[51.5175,-0.1310],[51.5130,-0.1290],[51.5085,-0.1275],[51.5030,-0.1265],[51.4990,-0.1330],[51.4965,-0.1440]]},
 {n:'38',dd:1,s:[[51.4960,-0.1450],[51.5025,-0.1470],[51.5067,-0.1420],[51.5100,-0.1350],[51.5135,-0.1290],[51.5175,-0.1210],[51.5240,-0.1150],[51.5320,-0.1060]]},
 {n:'159',dd:1,s:[[51.5150,-0.1440],[51.5110,-0.1370],[51.5085,-0.1290],[51.5040,-0.1268],[51.5010,-0.1200],[51.4995,-0.1130],[51.4960,-0.1060],[51.4945,-0.1005]]},
 {n:'RV1',dd:0,s:[[51.5110,-0.1210],[51.5075,-0.1170],[51.5050,-0.1120],[51.5070,-0.1000],[51.5055,-0.0890],[51.5040,-0.0790]]}];
G.PIERS = [['Westminster Pier',51.5017,-0.1232],['Embankment Pier',51.5075,-0.1210],['Festival Pier',51.5063,-0.1165],['Blackfriars Pier',51.5097,-0.1045],['Bankside Pier',51.5080,-0.0985],['London Bridge City Pier',51.5065,-0.0840],['Tower Pier',51.5070,-0.0790]];
G.VEH = { // real dimensions at 8 px/m: len,wid px; acc,max,brk px/s(^2); turn rad/s; grip; hp; price
 hatch:{n:'Fenwick Pip',len:32,wid:14,acc:150,max:300,brk:330,turn:2.9,grip:7,hp:100,price:1200,cls:'car'},
 saloon:{n:'Carrick Regent',len:38,wid:15,acc:160,max:330,brk:340,turn:2.6,grip:6.5,hp:130,price:5500,cls:'car'},
 sports:{n:'Halden RS',len:36,wid:15,acc:230,max:410,brk:400,turn:2.8,grip:5.5,hp:100,price:9000,cls:'car'},
 super:{n:'Vantage Corsa',len:37,wid:16,acc:290,max:500,brk:460,turn:2.5,grip:4.8,hp:100,price:30000,cls:'car'},
 suv:{n:'Landrake Ranger',len:39,wid:16,acc:135,max:290,brk:310,turn:2.4,grip:6.5,hp:190,price:3200,cls:'car'},
 van:{n:'Bexley Transit',len:42,wid:16,acc:110,max:250,brk:280,turn:2.1,grip:6.5,hp:160,price:1600,cls:'car'},
 delivery:{n:'Parcelforce Box',len:52,wid:18,acc:95,max:220,brk:260,turn:1.9,grip:6,hp:180,price:2000,cls:'car'},
 taxi:{n:'LTC Black Cab',len:37,wid:16,acc:135,max:270,brk:320,turn:3.3,grip:7,hp:150,price:0,cls:'car'},
 bus:{n:'Double-Decker',len:90,wid:20,acc:70,max:190,brk:230,turn:1.45,grip:7,hp:400,price:0,cls:'car'},
 sbus:{n:'Single-Decker',len:84,wid:20,acc:75,max:200,brk:240,turn:1.5,grip:7,hp:350,price:0,cls:'car'},
 police:{n:'Police Interceptor',len:38,wid:15,acc:220,max:410,brk:400,turn:2.8,grip:6,hp:160,price:0,cls:'car'},
 ambulance:{n:'Ambulance',len:52,wid:18,acc:150,max:320,brk:320,turn:2.1,grip:6.5,hp:180,price:0,cls:'car'},
 fire:{n:'Fire Engine',len:68,wid:20,acc:110,max:280,brk:290,turn:1.7,grip:6.5,hp:350,price:0,cls:'car'},
 moto:{n:'Kestrel 600',len:17,wid:7,acc:250,max:420,brk:380,turn:3.8,grip:5,hp:60,price:900,cls:'bike'},
 bike:{n:'Rental Bicycle',len:15,wid:5,acc:55,max:120,brk:150,turn:3.4,grip:9,hp:30,price:0,cls:'bike'}};
G.COLORS = ['#c8c8cc','#2b2e36','#a52a2a','#27508a','#2f7a4f','#d8d0b0','#7a7f86','#c9772b','#6e3a8a','#e6e6e6'];

// display name of a line from the single network source: 'Victoria line', 'Elizabeth line', 'Thameslink'
G.lineName = L => L.t === 'nr' || / line$/i.test(L.n) ? L.n : L.n + ' line';
// ---- rolling stock (single source for world trains, platforms and interiors). Lengths in metres, per real stock.
// doors: per car side, positions as fractions of car length, w = door width (m). seat: 'long' longitudinal, 'mix' longitudinal + transverse bays, 'trans' 2+2 transverse.
G.STOCK = {
  '1972': { n: 'London Underground 1972 Stock', cars: 7, len: 16.0, wid: 2.64, deep: 1, doors: [[.12, .8], [.38, 1.6], [.62, 1.6], [.88, .8]], seat: 'mix', moq: ['#7a1f2a', '#d4a020', '#203a7a'], pole: '#e8c21a', wall: '#e8e6de', floor: '#6a6a66', gang: 0, wc: 0 },
  '1973': { n: 'London Underground 1973 Stock', cars: 6, len: 17.5, wid: 2.63, deep: 1, doors: [[.1, .8], [.36, 1.6], [.64, 1.6], [.9, .8]], seat: 'mix', moq: ['#1d2f6e', '#d42a2a', '#3a9ad4'], pole: '#e8c21a', wall: '#ecebe4', floor: '#5c5f63', gang: 0, wc: 1 },
  '1992': { n: 'London Underground 1992 Stock', cars: 8, len: 16.25, wid: 2.62, deep: 1, doors: [[.12, .8], [.37, 1.66], [.63, 1.66], [.88, .8]], seat: 'long', moq: ['#b8202a', '#2a2a6a', '#e0b030'], pole: '#e8c21a', wall: '#e6e4dc', floor: '#585a5e', gang: 0, wc: 1 },
  '1995': { n: 'London Underground 1995 Stock', cars: 6, len: 17.77, wid: 2.63, deep: 1, doors: [[.11, .8], [.36, 1.66], [.64, 1.66], [.89, .8]], seat: 'long', moq: ['#1a1a1a', '#c8102e', '#e8c21a'], pole: '#e8c21a', wall: '#e9e8e2', floor: '#5a5d60', gang: 0, wc: 1 },
  '1996': { n: 'London Underground 1996 Stock', cars: 7, len: 17.77, wid: 2.63, deep: 1, doors: [[.11, .8], [.36, 1.66], [.64, 1.66], [.89, .8]], seat: 'long', moq: ['#5a6066', '#2a4a8a', '#c8102e'], pole: '#e8c21a', wall: '#e9e8e2', floor: '#55585c', gang: 0, wc: 1 },
  '2009': { n: 'London Underground 2009 Stock', cars: 8, len: 16.6, wid: 2.62, deep: 1, doors: [[.13, .8], [.37, 1.66], [.63, 1.66], [.87, .8]], seat: 'long', moq: ['#1a3a8a', '#0098d4', '#c8102e'], pole: '#e8c21a', wall: '#ecebe6', floor: '#4f5458', gang: 0, wc: 1 },
  'S7': { n: 'London Underground S7 Stock', cars: 7, len: 16.6, wid: 2.92, deep: 0, doors: [[.2, 1.6], [.5, 1.6], [.8, 1.6]], seat: 'long', moq: ['#1d3a8c', '#c8102e', '#7b3f98', '#2e8b57'], pole: '#e8c21a', wall: '#eeede8', floor: '#5a5d61', gang: 1, wc: 1 },
  'S8': { n: 'London Underground S8 Stock', cars: 8, len: 16.6, wid: 2.92, deep: 0, doors: [[.2, 1.6], [.5, 1.6], [.8, 1.6]], seat: 'mix', moq: ['#1d3a8c', '#c8102e', '#7b3f98', '#2e8b57'], pole: '#e8c21a', wall: '#eeede8', floor: '#5a5d61', gang: 1, wc: 1 },
  '345': { n: 'Class 345 Aventra', cars: 9, len: 22.5, wid: 2.78, deep: 0, doors: [[.2, 1.6], [.5, 1.6], [.8, 1.6]], seat: 'long', moq: ['#2b2d6e', '#6950a1', '#3f9fd8'], pole: '#9aa0a8', wall: '#f0f0ee', floor: '#4a4d52', gang: 1, wc: 1 },
  '700': { n: 'Class 700 Desiro City', cars: 8, len: 20.0, wid: 2.8, deep: 0, doors: [[.27, 1.5], [.73, 1.5]], seat: 'trans', moq: ['#2a2e44', '#5a4a8a', '#e9438d'], pole: '#c0c4c8', wall: '#efefea', floor: '#5c5a58', gang: 1, wc: 1 },
  '465': { n: 'Class 465 Networker', cars: 8, len: 20.0, wid: 2.81, deep: 0, doors: [[.27, 1.6], [.73, 1.6]], seat: 'trans', moq: ['#1e3e7a', '#d4a020', '#5a6a8a'], pole: '#c0c4c8', wall: '#e4e2d8', floor: '#5f5c58', gang: 0, wc: 1 },
  '450': { n: 'Class 450 Desiro', cars: 8, len: 20.0, wid: 2.8, deep: 0, doors: [[.27, 1.3], [.73, 1.3]], seat: 'trans', moq: ['#3a5a9a', '#d6202a', '#2a2a3a'], pole: '#c0c4c8', wall: '#ecebe4', floor: '#5c5a58', gang: 1, wc: 1 },
  '377': { n: 'Class 377 Electrostar', cars: 8, len: 20.0, wid: 2.8, deep: 0, doors: [[.27, 1.3], [.73, 1.3]], seat: 'trans', moq: ['#3a4a3a', '#8cc63e', '#2a2a2a'], pole: '#c0c4c8', wall: '#ecebe4', floor: '#5c5a58', gang: 1, wc: 1 },
  '720': { n: 'Class 720 Aventra', cars: 10, len: 20.0, wid: 2.78, deep: 0, doors: [[.27, 1.5], [.73, 1.5]], seat: 'trans', moq: ['#2a2a3a', '#d70428', '#5a5a6a'], pole: '#c0c4c8', wall: '#f0f0ee', floor: '#4f5257', gang: 1, wc: 1 },
  '800': { n: 'Class 800 Azuma', cars: 9, len: 26.0, wid: 2.7, deep: 0, doors: [[.06, .9], [.94, .9]], seat: 'trans', moq: ['#a01a2a', '#3a2a2a', '#d4a020'], pole: '#c0c4c8', wall: '#ece9e2', floor: '#4a4442', gang: 1, wc: 1 },
  '390': { n: 'Class 390 Pendolino', cars: 11, len: 24.0, wid: 2.73, deep: 0, doors: [[.06, .9], [.94, .9]], seat: 'trans', moq: ['#1a2a3a', '#004354', '#c8c8c8'], pole: '#c0c4c8', wall: '#e6e4dc', floor: '#3e3e42', gang: 1, wc: 1 },
  '357': { n: 'Class 357 Electrostar', cars: 8, len: 20.0, wid: 2.8, deep: 0, doors: [[.27, 1.3], [.73, 1.3]], seat: 'trans', moq: ['#5a1a4a', '#b7007c', '#2a2a2a'], pole: '#c0c4c8', wall: '#ecebe4', floor: '#5c5a58', gang: 1, wc: 1 }
};
G.stockOf = L => G.STOCK[L.stock] || G.STOCK['1995'];
G.nCars = L => L.id === 'WAC' ? 4 : (G.stockOf(L).cars || 7);
// platform type at a station for a line: deep-level tube, subsurface, modern with platform screen doors, surface (canopies), terminus (shed + buffers)
const PSD_JUB = { WES: 1, WAT: 1, SWK: 1, LBG: 1 }, TERMINI = { WAT: 1, VIC: 1, CHX: 1, CST: 1, LST: 1, KGX: 1, EUS: 1, FST: 1, SPX: 1 };
G.platType = (stn, L) => { if (L.t === 'elz') return 'psd'; if (L.id === 'JUB') return PSD_JUB[stn.id] ? 'psd' : 'deep'; if (L.plat === 'sub') return stn.id === 'FAR' ? 'surface' : 'sub';
  if (L.t === 'nr') { if (L.id === 'TL') return stn.id === 'BLF' || stn.id === 'LBG' ? 'surface' : 'sub'; const j = L.stops.findIndex(s => s.id === stn.id); const end = j === 0 || j === L.stops.length - 1; return TERMINI[stn.id] && end ? 'terminus' : 'surface'; }
  return 'deep'; };
// real service patterns: outbound trains from London termini run to different destinations (index 0: direction away from the first stop)
G.DEST_ALT = {
  SWR: [['Woking', 'Guildford', 'Portsmouth Harbour', 'Southampton Central', 'Reading', 'Windsor & Eton Riverside', 'Hampton Court', 'Dorking', 'Weymouth', 'Basingstoke'], null],
  SE: [['Dartford', 'Hastings', 'Sevenoaks', 'Orpington', 'Gravesend', 'Ashford International'], null],
  SEC: [['Gravesend', 'Dartford', 'Hayes', 'Orpington', 'Sevenoaks'], null],
  SN: [['Brighton', 'Epsom', 'East Grinstead', 'Littlehampton', 'Eastbourne', 'Bognor Regis'], null],
  GA: [['Norwich', 'Colchester', 'Southend Victoria', 'Ipswich', 'Chelmsford', 'Braintree'], null],
  LN: [['Edinburgh', 'Leeds', 'Newcastle', 'York', 'Lincoln', 'Aberdeen'], null],
  AV: [['Manchester Piccadilly', 'Glasgow Central', 'Birmingham New Street', 'Liverpool Lime Street', 'Holyhead'], null],
  C2: [['Shoeburyness', 'Southend Central', 'Grays', 'Pitsea'], null],
  TL: [['Brighton', 'Gatwick Airport', 'Horsham', 'Three Bridges', 'Sevenoaks'], ['Bedford', 'Luton', 'Cambridge', 'Peterborough', 'St Albans City']]
};
