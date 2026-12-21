import sys, collections
path = sys.argv[1]
roots = sys.argv[2].split(',')
lem_by_root = collections.defaultdict(collections.Counter)
root_words = collections.defaultdict(set)
for line in open(path, encoding='utf-8'):
    parts = line.rstrip('\n').split('\t')
    if len(parts) < 4: continue
    loc, form, pos, feats = parts
    f = feats.split('|')
    root = next((x[5:] for x in f if x.startswith('ROOT:')), None)
    lem = next((x[4:] for x in f if x.startswith('LEM:')), None)
    if root in roots:
        w = ':'.join(loc.split(':')[:3])
        root_words[root].add(w)
        lem_by_root[root][(lem, pos)] += 1
for r in roots:
    print(r, len(root_words[r]), ' | '.join(f'{l}/{p}:{c}' for (l,p),c in lem_by_root[r].most_common(8)))
