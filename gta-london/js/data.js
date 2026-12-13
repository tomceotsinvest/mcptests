'use strict';
// ===== GTA LONDON — geographic & game data =====
const G = window.G = { W: 12000, H: 8500, CS: 10, S: {} };
G.ll = (la, lo) => [(lo + 0.25) * 44444, (51.575 - la) * 71375];
G.rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
G.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
G.lerp = (a, b, t) => a + (b - a) * t;
G.dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
G.angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// Thames centre line (lat,lon) flowing west -> east, with a loop round the Isle of Dogs
G.RIVER = [[51.4800,-0.2500],[51.4880,-0.2310],[51.4760,-0.2200],[51.4668,-0.2130],[51.4630,-0.1990],[51.4645,-0.1885],[51.4780,-0.1750],[51.4818,-0.1695],
 [51.4850,-0.1560],[51.4850,-0.1510],[51.4860,-0.1400],[51.4890,-0.1280],[51.4960,-0.1235],[51.5020,-0.1220],[51.5075,-0.1190],[51.5102,-0.1100],[51.5108,-0.1040],
 [51.5090,-0.0900],[51.5065,-0.0820],[51.5055,-0.0754],[51.5030,-0.0690],[51.5013,-0.0600],[51.5015,-0.0500],[51.5040,-0.0400],[51.5085,-0.0330],[51.5020,-0.0290],
 [51.4950,-0.0270],[51.4895,-0.0200],[51.4860,-0.0120],[51.4860,-0.0050],[51.4930,-0.0030],[51.5030,-0.0035],[51.5085,-0.0020],[51.5108,0.0050],[51.5108,0.0120],[51.5090,0.0200]];
G.RIVER_HW = 60;
G.BRIDGES = [['Hammersmith Bridge',51.4880,-0.2310,'B'],['Putney Bridge',51.4668,-0.2130,'B'],['Wandsworth Bridge',51.4645,-0.1885,'B'],['Battersea Bridge',51.4818,-0.1695,'B'],
 ['Albert Bridge',51.4828,-0.1640,'C'],['Chelsea Bridge',51.4850,-0.1530,'B'],['Vauxhall Bridge',51.4885,-0.1285,'A'],['Lambeth Bridge',51.4950,-0.1232,'B'],
 ['Westminster Bridge',51.5008,-0.1220,'A'],['Waterloo Bridge',51.5088,-0.1160,'A'],['Blackfriars Bridge',51.5106,-0.1060,'A'],['Southwark Bridge',51.5085,-0.0945,'B'],
 ['London Bridge',51.5079,-0.0877,'A'],['Tower Bridge',51.5055,-0.0754,'A'],['Blackwall Tunnel',51.5108,0.0100,'B']];
// embankments: [name, side(+1 left bank / -1 right bank), from lat/lon, to lat/lon, class]
G.EMB = [['Victoria Embankment',1,[51.5000,-0.1222],[51.5104,-0.1050],'B'],['Albert Embankment',-1,[51.4890,-0.1280],[51.5000,-0.1222],'B'],
 ['Chelsea Embankment',1,[51.4818,-0.1690],[51.4885,-0.1285],'C'],['Queen\'s Walk',-1,[51.5004,-0.1215],[51.5095,-0.0920],'C'],
 ['Tooley Street',-1,[51.5072,-0.0870],[51.5035,-0.0715],'B'],['Wapping High Street',1,[51.5040,-0.0730],[51.5062,-0.0345],'C'],
 ['Westferry Road',-1,[51.5000,-0.0290],[51.4900,-0.0215],'B']];

G.DIST = [ // name, lat, lon, style, ped density, traffic density, block size
 ['Westminster',51.4985,-0.1300,'gov',.8,.9,[300,230]],['Trafalgar Square',51.5082,-0.1281,'gov',1.4,1,[260,220]],['Soho',51.5133,-0.1342,'soho',1.4,.8,[170,140]],
 ['Mayfair',51.5100,-0.1480,'mayfair',.8,.7,[190,160]],['Oxford Street',51.5158,-0.1480,'oxford',1.5,1,[240,170]],['Marylebone',51.5200,-0.1560,'mayfair',.7,.7,[210,170]],
 ['Covent Garden',51.5118,-0.1225,'soho',1.4,.7,[170,150]],['Holborn',51.5170,-0.1160,'stone',.9,.9,[230,180]],['Bloomsbury',51.5235,-0.1270,'bloom',.8,.6,[220,180]],
 ['City of London',51.5130,-0.0900,'city',1,.9,[200,170]],['Waterloo',51.5000,-0.1090,'south',1,.9,[250,200]],['South Bank',51.5055,-0.1010,'south',1.2,.7,[260,200]],
 ['London Bridge',51.5030,-0.0830,'south',1,.9,[240,190]],['Battersea',51.4770,-0.1600,'brick',.6,.6,[280,210]],['Vauxhall',51.4870,-0.1180,'south',.7,1,[290,220]],
 ['Clapham',51.4650,-0.1500,'brick',.8,.7,[290,220]],['Brixton',51.4620,-0.1150,'brick',1,.8,[270,210]],['Kensington',51.4970,-0.1800,'stucco',.7,.7,[300,230]],
 ['Chelsea',51.4880,-0.1700,'stucco',.7,.6,[280,220]],['Paddington',51.5160,-0.1770,'stucco',.9,.9,[260,200]],['Notting Hill',51.5110,-0.2000,'pastel',1,.7,[240,200]],
 ['Hammersmith',51.4930,-0.2250,'brick',.8,.9,[300,230]],['Shepherd\'s Bush',51.5060,-0.2200,'brick',.9,.8,[280,220]],['Camden Town',51.5390,-0.1430,'camden',1.5,.8,[240,190]],
 ['King\'s Cross',51.5325,-0.1230,'rail',1,.9,[300,230]],['Euston',51.5270,-0.1340,'bloom',.9,.8,[260,200]],['Islington',51.5370,-0.1030,'brick',.8,.6,[270,210]],
 ['Regent\'s Park',51.5310,-0.1545,'mayfair',.5,.5,[330,260]],['Shoreditch',51.5260,-0.0780,'ware',1.2,.7,[230,190]],['Whitechapel',51.5190,-0.0600,'ware',1,.8,[270,210]],
 ['Canary Wharf',51.5040,-0.0190,'dock',1,.8,[380,300]],['Stratford',51.5400,-0.0030,'dock',1,.8,[320,250]],['Greenwich',51.4800,-0.0130,'brick',.6,.5,[300,230]],
 ['Mile End',51.5300,-0.0330,'brick',.6,.6,[320,250]],['Pimlico',51.4890,-0.1390,'stucco',.6,.6,[260,200]],['Deptford',51.4850,-0.0450,'ware',.5,.5,[330,260]],['Hackney',51.5450,-0.0560,'brick',.6,.6,[300,230]],['Poplar',51.5150,-0.0200,'brick',.6,.6,[300,230]],['Maida Vale',51.5330,-0.1900,'stucco',.6,.6,[300,230]],['Fulham',51.4780,-0.2000,'brick',.6,.6,[300,230]],['Bermondsey',51.4950,-0.0700,'ware',.6,.6,[300,230]],['Putney',51.4600,-0.2150,'brick',.5,.5,[340,260]],['Kentish Town',51.5560,-0.1400,'brick',.7,.6,[300,230]],['West Ham',51.5250,0.0100,'brick',.6,.6,[320,250]],['Lewisham',51.4600,-0.0200,'brick',.5,.5,[340,260]],['Peckham',51.4750,-0.0700,'brick',.6,.5,[320,250]]];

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
// specials guaranteed: kind, lat, lon, extra
G.SPECIALS = [['hospital',51.4985,-0.1180],['hospital',51.5195,-0.0590],['hospital',51.4960,-0.1830],['police',51.5112,-0.1400],['police',51.5370,-0.1440],['police',51.5140,-0.0950],['police',51.4640,-0.1130],['police',51.5050,-0.0230],['police',51.5000,-0.1080],
 ['fire',51.5290,-0.1330],['fire',51.5020,-0.0960],['fire',51.4900,-0.1760],['cinema',51.5118,-0.1305],['cinema',51.5405,-0.1450],['cinema',51.4625,-0.1130],['museum',51.5200,-0.1280],['museum',51.4966,-0.1722],['library',51.5215,-0.1320],['library',51.4655,-0.1125],
 ['gym',51.5100,-0.1330],['gym',51.5380,-0.1410],['gym',51.5240,-0.0790],['dealer',51.5085,-0.1510],['dealer',51.4850,-0.1160],['dealer',51.5410,-0.0120],['mall',51.5430,-0.0060],['mall',51.5150,-0.1530],['mall',51.5040,-0.0200],
 ['garage',51.5138,-0.1318],['garage',51.5020,-0.1280],['garage',51.5340,-0.1270],['garage',51.5130,-0.0880],['bank',51.5128,-0.0890],['bank',51.5045,-0.0210],['bank',51.5100,-0.1455],['super',51.5395,-0.1440],['super',51.4640,-0.1180],['super',51.5108,-0.1585],
 ['warehouse',51.5255,-0.0770],['warehouse',51.4790,-0.0320],['warehouse',51.4790,-0.1590],['hotel',51.5080,-0.1500],['hotel',51.4990,-0.1330],['hotel',51.5120,-0.1260]];
// ownable properties (kind, lat, lon, name, price, rentPerHour)
G.PROPS = [['flats',51.4975,-0.1840,'Kensington Flat',3500,0],['flats',51.5130,-0.1340,'Soho Loft',6500,0],['flats',51.5020,-0.1060,'South Bank Penthouse',12000,0],['flats',51.5385,-0.1435,'Camden Studio',2200,0],
 ['cafe',51.5380,-0.1420,'Camden Café (business)',8000,28],['conv',51.4630,-0.1160,'Brixton Corner Shop (business)',6000,22],['gym',51.5235,-0.0795,'Shoreditch Gym (business)',14000,48]];

G.PARKS = [
 {n:'Hyde Park',p:[[51.5120,-0.1592],[51.5106,-0.1745],[51.5038,-0.1745],[51.5038,-0.1592],[51.5075,-0.1580]],lake:[51.5058,-0.1665,160,26]},
 {n:'Kensington Gardens',p:[[51.5106,-0.1740],[51.5100,-0.1868],[51.5042,-0.1868],[51.5038,-0.1740]],lake:[51.5075,-0.1790,70,18]},
 {n:'Green Park',p:[[51.5052,-0.1490],[51.5062,-0.1445],[51.5042,-0.1418],[51.5036,-0.1480]]},
 {n:'St James\'s Park',p:[[51.5040,-0.1372],[51.5042,-0.1302],[51.5014,-0.1308],[51.5016,-0.1372]],lake:[51.5028,-0.1338,70,14]},
 {n:'Regent\'s Park',ell:[51.5305,-0.1545,0.0075,0.0092],lake:[51.5280,-0.1575,60,20]},
 {n:'Battersea Park',p:[[51.4806,-0.1620],[51.4806,-0.1530],[51.4750,-0.1530],[51.4750,-0.1620]],lake:[51.4778,-0.1578,60,14]},
 {n:'Clapham Common',p:[[51.4640,-0.1560],[51.4640,-0.1400],[51.4575,-0.1400],[51.4575,-0.1560]],lake:[51.4608,-0.1500,50,16]},
 {n:'Holland Park',p:[[51.5045,-0.2060],[51.5045,-0.2005],[51.5005,-0.2005],[51.5005,-0.2060]]},
 {n:'Victoria Park',p:[[51.5385,-0.0440],[51.5385,-0.0330],[51.5340,-0.0330],[51.5340,-0.0440]],lake:[51.5362,-0.0385,50,16]},
 {n:'Greenwich Park',p:[[51.4775,-0.0040],[51.4775,0.0030],[51.4725,0.0030],[51.4725,-0.0040]]},
 {n:'Russell Square',p:[[51.5222,-0.1260],[51.5222,-0.1235],[51.5206,-0.1235],[51.5206,-0.1260]]},
 {n:'Primrose Hill',p:[[51.5420,-0.1625],[51.5420,-0.1560],[51.5385,-0.1560],[51.5385,-0.1625]]},
 {n:'Kennington Park',p:[[51.4860,-0.1070],[51.4860,-0.1040],[51.4838,-0.1040],[51.4838,-0.1070]]}];

// roads (arterials): name, class, [[lat,lon]...]
G.ARTS = [
 ['Oxford Street','A',[[51.5136,-0.1586],[51.5152,-0.1415],[51.5165,-0.1310],[51.5174,-0.1200],[51.5172,-0.1050],[51.5165,-0.0990]]],
 ['Cheapside','B',[[51.5165,-0.0990],[51.5150,-0.0930],[51.5133,-0.0890]]],
 ['Bayswater Road','A',[[51.5136,-0.1586],[51.5126,-0.1700],[51.5115,-0.1830],[51.5094,-0.1967],[51.5070,-0.2100],[51.5046,-0.2187],[51.5030,-0.2330],[51.5022,-0.2420]]],
 ['Park Lane','A',[[51.5136,-0.1586],[51.5075,-0.1562],[51.5027,-0.1527]]],
 ['Knightsbridge','A',[[51.5027,-0.1527],[51.5015,-0.1607],[51.5017,-0.1700],[51.5018,-0.1780],[51.5010,-0.1925],[51.4995,-0.2050],[51.4955,-0.2200],[51.4927,-0.2251]]],
 ['Piccadilly','A',[[51.5027,-0.1527],[51.5067,-0.1428],[51.5100,-0.1347]]],
 ['Regent Street','A',[[51.5152,-0.1415],[51.5125,-0.1380],[51.5100,-0.1347]]],
 ['Haymarket','B',[[51.5100,-0.1347],[51.5090,-0.1315],[51.5082,-0.1281]]],
 ['The Strand','A',[[51.5082,-0.1281],[51.5100,-0.1200],[51.5115,-0.1140],[51.5128,-0.1060],[51.5128,-0.1000],[51.5122,-0.0950],[51.5120,-0.0900],[51.5110,-0.0830],[51.5100,-0.0770]]],
 ['Whitehall','A',[[51.5082,-0.1281],[51.5040,-0.1268],[51.5009,-0.1282]]],
 ['Victoria Street','A',[[51.5009,-0.1282],[51.4985,-0.1340],[51.4970,-0.1400],[51.4965,-0.1447]]],
 ['The Mall','A',[[51.5082,-0.1281],[51.5060,-0.1310],[51.5040,-0.1355],[51.5030,-0.1385]]],
 ['Birdcage Walk','B',[[51.5009,-0.1282],[51.5006,-0.1340],[51.5003,-0.1380]]],
 ['Constitution Hill','B',[[51.5022,-0.1385],[51.5030,-0.1460],[51.5027,-0.1527]]],
 ['Buckingham Palace Road','B',[[51.5003,-0.1385],[51.4985,-0.1420],[51.4965,-0.1447]]],
 ['Euston Road','A',[[51.5195,-0.1760],[51.5215,-0.1650],[51.5222,-0.1571],[51.5245,-0.1450],[51.5265,-0.1350],[51.5300,-0.1245],[51.5322,-0.1150],[51.5322,-0.1058]]],
 ['Edgware Road','A',[[51.5136,-0.1586],[51.5200,-0.1680],[51.5290,-0.1725],[51.5400,-0.1760],[51.5500,-0.1780]]],
 ['Camden High Street','A',[[51.5282,-0.1337],[51.5340,-0.1380],[51.5392,-0.1426],[51.5440,-0.1520],[51.5500,-0.1600]]],
 ['York Way','B',[[51.5300,-0.1245],[51.5380,-0.1230],[51.5480,-0.1225],[51.5550,-0.1220]]],
 ['Pentonville Road','B',[[51.5322,-0.1058],[51.5400,-0.1050],[51.5480,-0.1040],[51.5550,-0.1030]]],
 ['Farringdon Road','B',[[51.5308,-0.1238],[51.5250,-0.1130],[51.5203,-0.1053],[51.5150,-0.1050],[51.5112,-0.1050]]],
 ['City Road','B',[[51.5322,-0.1058],[51.5290,-0.0950],[51.5263,-0.0873],[51.5240,-0.0780]]],
 ['Bishopsgate','A',[[51.5120,-0.0868],[51.5178,-0.0823],[51.5233,-0.0752],[51.5330,-0.0730],[51.5450,-0.0750],[51.5550,-0.0760]]],
 ['King William Street','B',[[51.5133,-0.0886],[51.5110,-0.0872]]],
 ['Whitechapel Road','A',[[51.5143,-0.0755],[51.5178,-0.0650],[51.5200,-0.0580],[51.5249,-0.0332],[51.5330,-0.0200],[51.5400,-0.0100],[51.5416,-0.0042],[51.5440,0.0100]]],
 ['Aldgate','B',[[51.5100,-0.0770],[51.5143,-0.0755]]],
 ['Kennington Road','A',[[51.4943,-0.1001],[51.4884,-0.1053],[51.4819,-0.1128],[51.4723,-0.1229],[51.4649,-0.1299],[51.4618,-0.1384],[51.4590,-0.1450]]],
 ['Brixton Road','A',[[51.4819,-0.1128],[51.4700,-0.1135],[51.4627,-0.1145],[51.4580,-0.1150]]],
 ['Westminster Bridge Road','A',[[51.5003,-0.1190],[51.4990,-0.1100],[51.4943,-0.1001]]],
 ['Wandsworth Road','A',[[51.4880,-0.1245],[51.4780,-0.1400],[51.4700,-0.1550],[51.4642,-0.1705],[51.4600,-0.1800]]],
 ['Cromwell Road','A',[[51.4990,-0.1640],[51.4960,-0.1700],[51.4941,-0.1738],[51.4945,-0.1829],[51.4920,-0.1934],[51.4910,-0.2100],[51.4927,-0.2251]]],
 ['Sloane Street','B',[[51.5015,-0.1607],[51.4960,-0.1590],[51.4924,-0.1565]]],
 ['King\'s Road','A',[[51.4924,-0.1565],[51.4870,-0.1730],[51.4800,-0.1850],[51.4730,-0.2000]]],
 ['Ebury Street','B',[[51.4924,-0.1565],[51.4935,-0.1500],[51.4965,-0.1447]]],
 ['Grosvenor Road','B',[[51.4965,-0.1447],[51.4900,-0.1440],[51.4850,-0.1480],[51.4776,-0.1520]]],
 ['Limehouse Link','A',[[51.5143,-0.0755],[51.5123,-0.0560],[51.5123,-0.0396],[51.5110,-0.0300],[51.5085,-0.0230],[51.5036,-0.0187]]],
 ['East India Dock Road','A',[[51.5110,-0.0300],[51.5125,-0.0150],[51.5147,0.0100],[51.5160,0.0180]]],
 ['Stratford Way','A',[[51.5147,0.0100],[51.5287,0.0070],[51.5416,-0.0042]]],
 ['Blackwall Approach','B',[[51.5147,0.0100],[51.5108,0.0100],[51.5003,0.0080],[51.4940,0.0100]]],
 ['Jamaica Road','A',[[51.5030,-0.0750],[51.4990,-0.0640],[51.4980,-0.0500],[51.4900,-0.0400],[51.4800,-0.0300],[51.4781,-0.0149],[51.4790,-0.0020]]],
 ['Borough Road','B',[[51.5075,-0.0877],[51.5010,-0.0940],[51.4943,-0.1001]]],
 ['Blackfriars Road','B',[[51.5075,-0.1040],[51.5020,-0.1030],[51.4985,-0.1015]]],
 ['Waterloo Road','B',[[51.5088,-0.1130],[51.5031,-0.1100],[51.4990,-0.1090]]],
 ['Fulham Palace Road','B',[[51.4927,-0.2251],[51.4880,-0.2330]]]];
G.RABT = [['Trafalgar Square',51.5082,-0.1281,50],['Piccadilly Circus',51.5100,-0.1347,36],['Hyde Park Corner',51.5027,-0.1527,56],['Marble Arch',51.5136,-0.1586,38],
 ['Elephant & Castle',51.4943,-0.1001,50],['Parliament Square',51.5009,-0.1290,40],['Victoria Memorial',51.5022,-0.1385,34]];

// Landmarks: id, name, lat, lon, w, h (footprint)
G.LM = [
 {id:'parl',n:'Palace of Westminster & Big Ben',ll:[51.4999,-0.1260],w:62,h:170},{id:'bpal',n:'Buckingham Palace',ll:[51.5013,-0.1428],w:74,h:150},
 {id:'eye',n:'London Eye',ll:[51.5030,-0.1186],w:34,h:34,r:62},{id:'shard',n:'The Shard',ll:[51.5036,-0.0868],w:52,h:52},
 {id:'stp',n:'St Paul\'s Cathedral',ll:[51.5140,-0.0984],w:112,h:84},{id:'tol',n:'Tower of London',ll:[51.5088,-0.0728],w:150,h:104},
 {id:'gh',n:'The Gherkin',ll:[51.5150,-0.0803],w:46,h:46},{id:'cw1',n:'One Canada Square',ll:[51.5056,-0.0195],w:46,h:46},{id:'cw2',n:'HSBC Tower',ll:[51.5050,-0.0140],w:42,h:42},{id:'cw3',n:'Citi Tower',ll:[51.5052,-0.0243],w:42,h:42},
 {id:'bps',n:'Battersea Power Station',ll:[51.4822,-0.1410],w:150,h:100},{id:'stpan',n:'St Pancras',ll:[51.5330,-0.1276],w:130,h:80,st:'KXG'},{id:'kgx',n:'King\'s Cross',ll:[51.5322,-0.1215],w:100,h:70},
 {id:'wat',n:'Waterloo Station',ll:[51.5035,-0.1118],w:170,h:100,st:'WAT'},{id:'vic',n:'Victoria Station',ll:[51.4950,-0.1452],w:140,h:90,st:'VIC'},{id:'pad',n:'Paddington Station',ll:[51.5165,-0.1765],w:150,h:84,st:'PAD'},
 {id:'lbg',n:'London Bridge Station',ll:[51.5052,-0.0840],w:140,h:80,st:'LBG'},{id:'eus',n:'Euston Station',ll:[51.5300,-0.1350],w:140,h:84,st:'EUS'},{id:'lst',n:'Liverpool Street Station',ll:[51.5190,-0.0800],w:140,h:80,st:'LST'},
 {id:'chx',n:'Charing Cross Station',ll:[51.5090,-0.1240],w:100,h:70,st:'CHX'},{id:'clj',n:'Clapham Junction',ll:[51.4650,-0.1695],w:150,h:84,st:'CLJ'},{id:'str',n:'Stratford Station',ll:[51.5420,-0.0070],w:140,h:84,st:'STR'},
 {id:'traf',n:'Trafalgar Square',ll:[51.5082,-0.1281],w:0,h:0,rab:1},{id:'picc',n:'Piccadilly Circus',ll:[51.5100,-0.1347],w:0,h:0,rab:1},{id:'oxc',n:'Oxford Circus',ll:[51.5152,-0.1415],w:0,h:0,pt:1},
 {id:'tbr',n:'Tower Bridge',ll:[51.5055,-0.0754],w:0,h:0,pt:1},{id:'marble',n:'Marble Arch',ll:[51.5136,-0.1586],w:0,h:0,rab:1},{id:'hpc',n:'Wellington Arch',ll:[51.5027,-0.1527],w:0,h:0,rab:1}];
// tube / rail stations: id, name, lat, lon
G.STN = `PAD|Paddington|51.5154|-0.1755|BAK|Baker Street|51.5226|-0.1571|OXC|Oxford Circus|51.5152|-0.1415|PIC|Piccadilly Circus|51.5100|-0.1347|CHX|Charing Cross|51.5080|-0.1247|EMB|Embankment|51.5074|-0.1223|WAT|Waterloo|51.5031|-0.1132|ELE|Elephant & Castle|51.4943|-0.1001|BND|Bond Street|51.5142|-0.1494|MAR|Marble Arch|51.5136|-0.1586|LAN|Lancaster Gate|51.5119|-0.1756|NHG|Notting Hill Gate|51.5094|-0.1967|QWY|Queensway|51.5107|-0.1877|SHB|Shepherd's Bush|51.5046|-0.2187|TCR|Tottenham Court Road|51.5165|-0.1310|HOL|Holborn|51.5174|-0.1200|BNK|Bank|51.5133|-0.0886|LST|Liverpool Street|51.5178|-0.0823|BTG|Bethnal Green|51.5270|-0.0549|MLE|Mile End|51.5249|-0.0332|STR|Stratford|51.5416|-0.0042|KXG|King's Cross St Pancras|51.5308|-0.1238|FAR|Farringdon|51.5203|-0.1053|MGT|Moorgate|51.5186|-0.0886|ALD|Aldgate|51.5143|-0.0755|THL|Tower Hill|51.5098|-0.0766|MON|Monument|51.5108|-0.0863|BLF|Blackfriars|51.5120|-0.1031|TMP|Temple|51.5111|-0.1141|WES|Westminster|51.5010|-0.1254|STJ|St James's Park|51.4994|-0.1335|VIC|Victoria|51.4965|-0.1447|SLS|Sloane Square|51.4924|-0.1565|SKN|South Kensington|51.4941|-0.1738|HSK|High Street Kensington|51.5009|-0.1925|HAM|Hammersmith|51.4927|-0.2251|ECT|Earl's Court|51.4914|-0.1934|GLR|Gloucester Road|51.4945|-0.1829|KNB|Knightsbridge|51.5015|-0.1607|HPC|Hyde Park Corner|51.5027|-0.1527|GRP|Green Park|51.5067|-0.1428|LEI|Leicester Square|51.5113|-0.1281|COV|Covent Garden|51.5129|-0.1243|RUS|Russell Square|51.5230|-0.1244|EUS|Euston|51.5282|-0.1337|EUQ|Euston Square|51.5258|-0.1359|WRS|Warren Street|51.5247|-0.1384|CAM|Camden Town|51.5392|-0.1426|KEN|Kennington|51.4884|-0.1053|OVL|Oval|51.4819|-0.1128|STK|Stockwell|51.4723|-0.1229|CLN|Clapham North|51.4649|-0.1299|CLC|Clapham Common|51.4618|-0.1384|BRX|Brixton|51.4627|-0.1145|VXL|Vauxhall|51.4861|-0.1253|PIM|Pimlico|51.4893|-0.1334|HBI|Highbury & Islington|51.5465|-0.1040|LBG|London Bridge|51.5052|-0.0864|SWK|Southwark|51.5039|-0.1052|BMD|Bermondsey|51.4979|-0.0637|CNW|Canada Water|51.4982|-0.0502|NGW|North Greenwich|51.5003|0.0039|WHM|West Ham|51.5287|0.0050|CNT|Canning Town|51.5147|0.0082|CWF|Canary Wharf|51.5036|-0.0187|WHC|Whitechapel|51.5195|-0.0612|SHD|Shoreditch High Street|51.5233|-0.0752|WAP|Wapping|51.5043|-0.0558|TGW|Tower Gateway|51.5101|-0.0743|LIM|Limehouse|51.5123|-0.0396|WFY|Westferry|51.5097|-0.0265|ISG|Island Gardens|51.4875|-0.0100|CUT|Cutty Sark|51.4827|-0.0096|GRW|Greenwich|51.4781|-0.0149|DEP|Deptford|51.4793|-0.0258|CLJ|Clapham Junction|51.4642|-0.1705|BTP|Battersea Park|51.4776|-0.1476|WBR|West Brompton|51.4870|-0.1953|KOL|Kensington Olympia|51.4983|-0.2106`.split('|').reduce((a, v, i, arr) => { if (i % 4 === 0) a.push({ id: v, n: arr[i + 1], ll: [+arr[i + 2], +arr[i + 3]] }); return a; }, []);
// Lines. t: tube|elz|nr|ovg|dlr; s: stops; wp: waypoints per segment index; tun: underground segment indices (tube: all)
G.LINES = [
 {id:'BAK',n:'Bakerloo',c:'#B36305',t:'tube',s:['PAD','BAK','OXC','PIC','CHX','EMB','WAT','ELE'],hw:150},
 {id:'CEN',n:'Central',c:'#DC241F',t:'tube',s:['SHB','NHG','QWY','LAN','MAR','BND','OXC','TCR','HOL','BNK','LST','BTG','MLE','STR'],hw:140},
 {id:'CIR',n:'Circle',c:'#FFD300',t:'tube',loop:1,s:['PAD','BAK','KXG','FAR','MGT','LST','ALD','THL','MON','BLF','TMP','EMB','WES','STJ','VIC','SLS','SKN','HSK','NHG'],hw:170},
 {id:'DIS',n:'District',c:'#007D32',t:'tube',s:['HAM','ECT','SKN','SLS','VIC','STJ','WES','EMB','TMP','BLF','MON','THL','WHC','MLE'],hw:150},
 {id:'HAC',n:'Hammersmith & City',c:'#F4A9BE',t:'tube',s:['HAM','PAD','BAK','EUQ','KXG','FAR','MGT','LST','WHC','MLE'],hw:170},
 {id:'JUB',n:'Jubilee',c:'#A0A5A9',t:'tube',s:['BAK','BND','GRP','WES','WAT','SWK','LBG','BMD','CNW','NGW','CNT','WHM','STR'],hw:150},
 {id:'MET',n:'Metropolitan',c:'#9B0056',t:'tube',s:['BAK','EUQ','KXG','FAR','MGT','LST','ALD'],hw:170},
 {id:'NOR',n:'Northern',c:'#1a1a1a',t:'tube',s:['CAM','EUS','WRS','TCR','LEI','CHX','EMB','WAT','KEN','OVL','STK','CLN','CLC'],hw:130},
 {id:'PIC',n:'Piccadilly',c:'#0019A8',t:'tube',s:['HAM','ECT','GLR','SKN','KNB','HPC','GRP','PIC','LEI','COV','HOL','RUS','KXG'],hw:140},
 {id:'VIC',n:'Victoria',c:'#0098D8',t:'tube',s:['HBI','KXG','EUS','WRS','OXC','GRP','VIC','PIM','VXL','STK','BRX'],hw:120},
 {id:'WAC',n:'Waterloo & City',c:'#93CEBA',t:'tube',s:['WAT','BNK'],hw:240},
 {id:'ELZ',n:'Elizabeth line',c:'#6950A1',t:'elz',s:['PAD','BND','TCR','FAR','LST','WHC','STR'],tun:[0,1,2,3,4],wp:{5:[[51.5300,-0.0430]]},hw:240},
 {id:'SWR',n:'South Western Railway',c:'#2a3f6a',t:'nr',s:['WAT','VXL','CLJ'],hw:300},
 {id:'SOU',n:'Southern',c:'#3d7a3d',t:'nr',s:['VIC','BTP','CLJ'],wp:{0:[[51.4860,-0.1480]]},hw:300},
 {id:'SEA',n:'Southeastern',c:'#2d5f8a',t:'nr',s:['CHX','LBG','DEP','GRW'],wp:{0:[[51.5062,-0.1180],[51.5046,-0.1089]],1:[[51.5002,-0.0700],[51.4900,-0.0520]]},hw:300},
 {id:'GAN',n:'Greater Anglia',c:'#b0252b',t:'nr',s:['LST','STR'],wp:{0:[[51.5260,-0.0700],[51.5440,-0.0300]]},hw:300},
 {id:'OV1',n:'Overground (Windrush)',c:'#EE7C0E',t:'ovg',s:['HBI','SHD','WHC','WAP','CNW'],tun:[2,3],hw:240},
 {id:'OV2',n:'Overground (Mildmay)',c:'#EE7C0E',t:'ovg',s:['CLJ','WBR','KOL','SHB'],hw:240},
 {id:'DL1',n:'DLR',c:'#00AFAD',t:'dlr',s:['TGW','LIM','WFY','CWF','ISG','CUT','GRW'],tun:[4],hw:170},
 {id:'DL2',n:'DLR (Stratford)',c:'#00AFAD',t:'dlr',s:['STR','WHM','CNT','CWF'],hw:170}];
G.MODE = {tube:{k:2.5,v:760,a:150,d:200,dw:[9,13],cars:6,name:'Underground'},elz:{k:1.6,v:680,a:110,d:140,dw:[14,20],cars:7,name:'Elizabeth line'},nr:{k:1.2,v:520,a:80,d:110,dw:[18,26],cars:6,name:'National Rail'},ovg:{k:1.4,v:300,a:60,d:80,dw:[14,20],cars:4,name:'Overground'},dlr:{k:1.5,v:430,a:100,d:130,dw:[12,18],cars:3,name:'DLR'}};
// bus routes: number, colour/type, stop lat/lons
G.BUS = [
 {n:'11',dd:1,s:[[51.5178,-0.0830],[51.5133,-0.0886],[51.5140,-0.0990],[51.5110,-0.1140],[51.5082,-0.1250],[51.5009,-0.1282],[51.4970,-0.1400],[51.4965,-0.1447]]},
 {n:'24',dd:1,s:[[51.5392,-0.1426],[51.5282,-0.1337],[51.5195,-0.1330],[51.5152,-0.1415],[51.5100,-0.1347],[51.5082,-0.1281],[51.5040,-0.1268],[51.5009,-0.1282]]},
 {n:'12',dd:1,s:[[51.5094,-0.1967],[51.5115,-0.1830],[51.5136,-0.1586],[51.5152,-0.1415],[51.5165,-0.1310],[51.5174,-0.1200]]},
 {n:'159',dd:1,s:[[51.4627,-0.1145],[51.4723,-0.1229],[51.4819,-0.1128],[51.4943,-0.1001],[51.5031,-0.1132],[51.5003,-0.1190]]},
 {n:'C10',dd:0,s:[[51.4642,-0.1705],[51.4700,-0.1550],[51.4780,-0.1400],[51.4861,-0.1253],[51.4965,-0.1447]]}];
G.PIERS = [['Westminster Pier',51.5005,-0.1222],['Embankment Pier',51.5085,-0.1180],['Blackfriars Pier',51.5108,-0.1040],['London Bridge Pier',51.5075,-0.0870],['Tower Pier',51.5058,-0.0745],['Canary Wharf Pier',51.5075,-0.0300],['Greenwich Pier',51.4863,-0.0100]];
G.VEH = { // len,wid, acc, max, brk, turn(rad/s at ref), grip, hp, price, class
 hatch:{n:'Fenwick Pip',len:40,wid:19,acc:230,max:340,brk:430,turn:2.7,grip:7,hp:100,price:1200,cls:'car'},
 saloon:{n:'Carrick Regent',len:46,wid:20,acc:240,max:380,brk:440,turn:2.4,grip:6.5,hp:130,price:5500,cls:'car'},
 sports:{n:'Halden RS',len:44,wid:20,acc:340,max:470,brk:520,turn:2.6,grip:5.5,hp:100,price:9000,cls:'car'},
 super:{n:'Vantage Corsa',len:46,wid:21,acc:430,max:600,brk:600,turn:2.3,grip:4.8,hp:100,price:30000,cls:'car'},
 suv:{n:'Landrake Ranger',len:49,wid:23,acc:200,max:330,brk:400,turn:2.2,grip:6.5,hp:190,price:3200,cls:'car'},
 van:{n:'Bexley Transit',len:52,wid:23,acc:160,max:290,brk:360,turn:1.9,grip:6.5,hp:160,price:1600,cls:'car'},
 delivery:{n:'Parcelforce Box',len:60,wid:24,acc:140,max:260,brk:340,turn:1.7,grip:6,hp:180,price:2000,cls:'car'},
 taxi:{n:'LTC Black Cab',len:46,wid:21,acc:200,max:310,brk:420,turn:3.0,grip:7,hp:150,price:0,cls:'car'},
 bus:{n:'Double-Decker',len:74,wid:25,acc:110,max:230,brk:300,turn:1.5,grip:7,hp:400,price:0,cls:'car'},
 sbus:{n:'Single-Decker',len:62,wid:24,acc:120,max:240,brk:310,turn:1.6,grip:7,hp:350,price:0,cls:'car'},
 police:{n:'Police Interceptor',len:46,wid:20,acc:330,max:470,brk:520,turn:2.6,grip:6,hp:160,price:0,cls:'car'},
 ambulance:{n:'Ambulance',len:54,wid:23,acc:220,max:380,brk:420,turn:2,grip:6.5,hp:180,price:0,cls:'car'},
 fire:{n:'Fire Engine',len:68,wid:25,acc:160,max:330,brk:380,turn:1.6,grip:6.5,hp:350,price:0,cls:'car'},
 moto:{n:'Kestrel 600',len:30,wid:10,acc:360,max:480,brk:480,turn:3.6,grip:5,hp:60,price:900,cls:'bike'},
 bike:{n:'Rental Bicycle',len:24,wid:8,acc:90,max:150,brk:200,turn:3.2,grip:9,hp:30,price:0,cls:'bike'}};
G.COLORS = ['#c8c8cc','#2b2e36','#a52a2a','#27508a','#2f7a4f','#d8d0b0','#7a7f86','#c9772b','#6e3a8a','#e6e6e6'];
