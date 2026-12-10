import sys, os, re, glob, json
sys.path.insert(0, os.path.dirname(__file__))
from split_qp import analyse_qp
from split_ms import analyse_ms
B = os.environ.get('PACK_WORK', '.') + '/papers'

def key(f):
    b = os.path.basename(f)
    m = re.match(r'(June|Nov|November) (\d{4}) (QP|MS|IN|INS)', b)
    sess = ('June' if m.group(1) == 'June' else 'November') + ' ' + m.group(2)
    if 'AS-' in b:
        code = 'H020/0' + re.search(r'Paper (\d)', b).group(1)
    else:
        sfx = re.search(r'\((\d)\)\.pdf$', b)
        code = 'H420/0' + str(int(sfx.group(1)) + 1 if sfx else 1)
    return sess, code, m.group(3)

def papers():
    out = {}
    for f in glob.glob(B + '/*/*.pdf'):
        s, c, k = key(f)
        if k in ('IN', 'INS'): continue  # inserts identified by content later
        out.setdefault((s, c), {})[k] = f
    return out

if __name__ == '__main__':
    res = {}
    for (s, c), fs in sorted(papers().items()):
        qp = analyse_qp(fs['QP']); ms = analyse_ms(fs['MS'], len(qp['questions']))
        tot = sum(q['marks'] for q in qp['questions'])
        exp = 70 if c.startswith('H020') or c == 'H420/03' else 100
        flag = '' if len(qp['questions']) == len(ms['questions']) and tot == exp else '  <<<'
        print(f'{s:14} {c} QP {len(qp["questions"]):2} MS {len(ms["questions"]):2} marks {tot:3}/{exp}{flag}')
        res[f'{s}|{c}'] = dict(qp=qp, ms=ms, files=fs, exp=exp)
    json.dump(res, open(B + '/../analysis.json', 'w'))
