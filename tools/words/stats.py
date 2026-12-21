import sys, json, collections
path, spec = sys.argv[1], json.load(open(sys.argv[2]))
lem_words = collections.defaultdict(list); root_words = collections.defaultdict(set); root_of = {}
for line in open(path, encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) < 4: continue
    loc, form, pos, feats = p
    f = feats.split('|')
    root = next((x[5:] for x in f if x.startswith('ROOT:')), None)
    lem = next((x[4:] for x in f if x.startswith('LEM:')), None)
    w = tuple(int(x) for x in loc.split(':')[:3])
    if root: root_words[root].add(w)
    if lem:
        if not lem_words[(lem,pos)] or lem_words[(lem,pos)][-1][0] != w:
            lem_words[(lem,pos)].append((w, form))
        if root: root_of[(lem,pos)] = root
out = {}
for wid, (lem, pos) in spec.items():
    occ = lem_words.get((lem,pos), [])
    r = root_of.get((lem,pos))
    out[wid] = {"lemma": lem, "pos": pos, "count": len(occ), "root": r, "rootCount": len(root_words.get(r, ())),
                "first": "%d:%d" % occ[0][0][:2] if occ else None}
    print(wid, lem, pos, len(occ), r, out[wid]["rootCount"], out[wid]["first"])
json.dump(out, open(sys.argv[3], 'w'), ensure_ascii=False, indent=1)
