import json, collections, re, sys, unicodedata
N = lambda t: unicodedata.normalize('NFD', t)
sys.path.insert(0, '/home/claude/work/words')
from new_words import E
MORPH = '/home/claude/dl/morph/quran-morphology/quran-morphology.txt'
lem_words = collections.defaultdict(list); root_words = collections.defaultdict(list); root_of = {}; lems_by_root = collections.defaultdict(collections.Counter)
for line in open(MORPH, encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) < 4: continue
    loc, form, pos, feats = p
    f = feats.split('|')
    root = next((x[5:] for x in f if x.startswith('ROOT:')), None)
    lem = next((x[4:] for x in f if x.startswith('LEM:')), None)
    w = tuple(int(x) for x in loc.split(':')[:3])
    if root and (not root_words[root] or root_words[root][-1] != w): root_words[root].append(w)
    if lem:
        k = (N(lem), pos)
        if not lem_words[k] or lem_words[k][-1] != w: lem_words[k].append(w)
        if root: root_of[k] = root; root_of[N(lem)] = root; lems_by_root[root][(lem, pos)] += 1
lem_any = collections.defaultdict(list)
for (l, p_), ws in lem_words.items(): lem_any[l] += ws
SUR = json.load(open('/home/claude/work/words/surahs.json')) if False else None
TDK = {}
for line in open('tdk_verified.txt', encoding='utf-8'):
    if line.startswith('#') or '=' not in line: continue
    k, v = line.strip().split('=', 1); m, src = v.split('|'); TDK[k] = m
IND = {}
for line in open('indo_verified.txt', encoding='utf-8'):
    if line.startswith('#') or '=' not in line: continue
    k, v = line.strip().split('=', 1); IND[k] = v
TYPED = {'fikr': 'فِكْر', 'ikhlas': 'إِخْلَاص', 'tawhid': 'تَوْحِيد', 'tawakkul': 'تَوَكُّل'}
out, problems = [], []
for line in E.strip().split('\n'):
    c = line.split('|')
    if len(c) != 13: problems.append(f'columns {len(c)}: {line[:40]}'); continue
    wid, root, lem, pos, tr, meaning, rootTr, rootMeaning, countAs, tk, idw, fact, hook = c
    if lem == '*':
        ws = root_words.get(root, [])
    else:
        ws = sorted(set(w for L in lem.split(',') for w in (lem_words.get((N(L), pos), []) or lem_any.get(N(L), []))))
    if not ws:
        problems.append(f'{wid}: lemma {lem} {pos} not found; root {root} has: ' + ', '.join(f'{l}/{p_}:{n}' for (l, p_), n in lems_by_root.get(root, collections.Counter()).most_common(10)))
        continue
    r = root_of.get((N(lem.split(',')[0]), pos)) or root_of.get(N(lem.split(',')[0])) or (root if root in root_words else None)
    langs = []
    for w in [x for x in tk.split(',') if x]:
        if w not in TDK: problems.append(f'{wid}: Turkish {w} not verified'); continue
        langs.append({'lang': 'Turkish', 'word': w, 'meaning': TDK[w]})
    iw = [x for x in idw.split(',') if x]
    if iw:
        miss = [x for x in iw if x not in IND]
        if miss: problems.append(f'{wid}: Indonesian {miss} not verified')
        else: langs.append({'lang': 'Indonesian', 'word': ' · '.join(iw), 'meaning': ' · '.join(IND[x] for x in iw)})
    if not langs: problems.append(f'{wid}: no verified language'); continue
    first = ws[0]
    out.append(dict(id=wid, ar=TYPED.get(wid, lem.split(',')[0]), arTyped=wid in TYPED, tr=tr, meaning=meaning,
        root=' '.join(r) if r else None, rootTr=rootTr or None, rootMeaning=rootMeaning or None,
        count=len(ws), countAs=countAs, rootCount=len(root_words.get(r, [])) if r else None,
        firstRef=f'{first[0]}:{first[1]}', langs=langs, fact=fact, hook=hook))
print(len(out), 'ok;', len(problems), 'problems')
for p_ in problems: print(' -', p_)
json.dump(out, open('new_words.json', 'w'), ensure_ascii=False, indent=1)
