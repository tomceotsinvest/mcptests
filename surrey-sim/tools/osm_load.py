import glob, xml.etree.ElementTree as ET, pickle, sys
nodes, ways, rels = {}, {}, {}
for f in glob.glob(sys.argv[1] + '/*.xml'):
    r = ET.parse(f).getroot()
    for n in r.iter('node'):
        nodes[int(n.get('id'))] = (float(n.get('lat')), float(n.get('lon')), {t.get('k'): t.get('v') for t in n.iter('tag')})
    for w in r.iter('way'):
        ways[int(w.get('id'))] = ([int(nd.get('ref')) for nd in w.iter('nd')], {t.get('k'): t.get('v') for t in w.iter('tag')})
    for rl in r.iter('relation'):
        rels[int(rl.get('id'))] = ([(m.get('type'), int(m.get('ref')), m.get('role')) for m in rl.iter('member')], {t.get('k'): t.get('v') for t in rl.iter('tag')})
pickle.dump((nodes, ways, rels), open(sys.argv[2], 'wb'))
print(len(nodes), len(ways), len(rels))
