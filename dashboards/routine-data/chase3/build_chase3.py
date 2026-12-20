# Weekly three-game Chase chart (Pokémon index + Lorcana and One Piece Tome estimates, each rebased to 100).
# Usage: python3 build_chase3.py DATA.json OUTDIR [--issue N]
#   DATA.json = the one-row `data` column from chase3.sql run for that Saturday (see CHASE-WEEKLY.md).
# Writes two HTML files into OUTDIR (render them with render.sh):
#   chase3-social-YYYY-MM-DD.html  1080x1080 social card, same style as Tome Cards 12 (Dec 12)
#   chase3-email-YYYY-MM-DD.html   1200x700 chart for the Tome Cards issue
# Exits non-zero (and writes nothing) if the data looks incomplete, so a bad day never ships a wrong chart.
import os, sys, json, math, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
CARDS = os.path.join(HERE, 'assets')  # fonts + logo, kept beside this script so a routine can run it from a fresh clone

ap = argparse.ArgumentParser()
ap.add_argument('data'); ap.add_argument('outdir'); ap.add_argument('--issue', type=int)
a = ap.parse_args()
D = json.load(open(a.data))

# ---- checks -------------------------------------------------------------
probs = []
for k in ('pokemon', 'lorcana', 'onepiece'):
    if len(D.get(k) or []) != 31: probs.append(f'{k}: {len(D.get(k) or [])} days, expected 31')
for k in ('lorcana_cards', 'onepiece_cards'):
    if (D.get(k) or 0) < 40: probs.append(f'{k}: {D.get(k)} cards, expected 50')
if D.get('pokemon_last_date') != D.get('end'): probs.append(f"Pokémon index last date {D.get('pokemon_last_date')} is not {D.get('end')}")
if D.get('pokemon_level') is None or D.get('pokemon_week_pct') is None: probs.append('Pokémon level or week change missing')
if probs:
    print('STOP: ' + '; '.join(probs)); sys.exit(2)

MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
md = lambda s: f'{MON[int(s[5:7]) - 1]} {int(s[8:])}'
END, START = D['end'], D['start']
SERIES = [('pokemon', 'Pokémon', '#0D7959', 5), ('lorcana', 'Lorcana', '#6B4FA0', 3.5), ('onepiece', 'One Piece', '#B8432F', 3.5)]
last = {k: D[k][-1][1] for k, *_ in SERIES}
chg = {k: last[k] - 100 for k in last}
neg = lambda x: '0.0%' if f'{abs(x):.1f}' == '0.0' else ('−' if x < 0 else '+') + f'{abs(x):.1f}%'  # no sign on a change that rounds to zero

# ---- headline (describes the past 30 days only, no outlook) -------------
names = {k: n for k, n, *_ in SERIES}
ups = [k for k in chg if chg[k] >= 0.5]; downs = [k for k in chg if chg[k] <= -0.5]
lo_p, hi_p = round(min(abs(v) for v in chg.values())), round(max(abs(v) for v in chg.values()))
span = f'about {hi_p}%' if lo_p == hi_p else f'{lo_p}% to {hi_p}%'
if len(downs) == 3: head = f'All three games slid {span} in 30 days.'
elif len(ups) == 3: head = f'All three games rose {span} in 30 days.'
elif not ups and not downs: head = 'All three games held within 1% in 30 days.'
else:
    join = lambda ks: ' and '.join(names[k] for k in ks)
    flat = [k for k in chg if k not in ups and k not in downs]
    parts = []
    if ups: parts.append(f'{join(ups)} rose')
    if downs: parts.append(f'{join(downs)} slid')
    if flat: parts.append(f'{join(flat)} held steady')
    head = (', '.join(parts[:-1]) + ' while ' + parts[-1] if len(parts) > 1 else parts[0]) + ' in 30 days.'
    head = head[0].upper() + head[1:]

# ---- chart --------------------------------------------------------------
def chart(W, H, L, R, T, B, fs):
    vals = [v for k, *_ in SERIES for _, v in D[k]] + [100]
    lo, hi = math.floor(min(vals) - 0.5), math.ceil(max(vals) * 2) / 2
    if hi - max(vals) < 0.08: hi += 0.5
    rng = hi - lo
    step = 1 if rng <= 7 else 2 if rng <= 14 else 5
    n = 31
    X = lambda i: L + (W - L - R) * i / (n - 1)
    Y = lambda v: T + (H - T - B) * (hi - v) / (hi - lo)
    s = [f'<svg width="{W}" height="{H}" xmlns="http://www.w3.org/2000/svg" font-family="Source Sans 3">']
    v = math.ceil(lo / step) * step
    while v <= hi:
        s.append(f'<line x1="{L}" x2="{W-R}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" stroke="{"#9a9a92" if v == 100 else "#dedfd2"}" stroke-width="{1.6 if v == 100 else 1.2}"/>')
        s.append(f'<text x="{L-12}" y="{Y(v)+7:.1f}" text-anchor="end" font-size="{fs}" fill="#8a8a84">{v}</text>')
        v += step
    dates = [d for d, _ in D['pokemon']]
    for i in (0, 10, 20, 30):
        s.append(f'<text x="{X(i):.1f}" y="{H-12}" text-anchor="middle" font-size="{fs}" fill="#8a8a84">{md(dates[i])}</text>')
    ends = []
    for k, name, c, w in SERIES:
        pts = ' '.join(f'{X(i):.1f},{Y(v):.1f}' for i, (_, v) in enumerate(D[k]))
        s.append(f'<polyline points="{pts}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"/>')
        s.append(f'<circle cx="{X(n-1):.1f}" cy="{Y(last[k]):.1f}" r="6" fill="{c}"/>')
        ends.append([Y(last[k]), name, c, last[k]])
    ends.sort()
    gap = fs * 2.6
    for j in range(1, 3):
        if ends[j][0] - ends[j-1][0] < gap: ends[j][0] = ends[j-1][0] + gap
    if ends[-1][0] + fs * 1.3 > H - B:  # push the stack up if it runs off the bottom
        shift = ends[-1][0] + fs * 1.3 - (H - B)
        for e in ends: e[0] -= shift
    for y, name, c, v in ends:
        s.append(f'<text x="{W-R+18}" y="{y-2:.1f}" font-size="{fs+3}" font-weight="700" fill="{c}">{name}</text>')
        s.append(f'<text x="{W-R+18}" y="{y+fs+4:.1f}" font-size="{fs+1}" fill="#555">{v:.1f} · {neg(v-100)}</text>')
    s.append('</svg>')
    return ''.join(s)

# ---- shared style (copied from build-dec-10.py, fonts as absolute paths) --
FONTS = ''.join(
    f"@font-face{{font-family:'{fam}';font-weight:{w};src:url('file://{CARDS}/{f}')}}"
    for fam, w, f in [('EB Garamond', 700, 'eb-garamond-latin-700-normal.woff2'),
                      ('Source Sans 3', 400, 'source-sans-3-latin-400-normal.woff2'),
                      ('Source Sans 3', 600, 'source-sans-3-latin-600-normal.woff2'),
                      ('Source Sans 3', 700, 'source-sans-3-latin-700-normal.woff2')])
GREEN, CREAM, GOLDD, INK, GOLD = '#0D7959', '#FEFFEF', '#7A5A06', '#1a1a1a', '#FFB515'
METHOD = (f"Pokémon is the Tome Chase Index (50 cards), as of {md(END)}. Lorcana and One Piece are Tome estimates: "
          f"the average change of each game's top 50 cards since {md(START)}, with the five biggest gains and falls set aside. "
          "Ungraded Near Mint, JustTCG. A record of past prices, not advice.")
lvl = f"{D['pokemon_level']:,.0f}"
eyebrow = f'TOME CARDS · ISSUE {a.issue} · CHASE INDEX' if a.issue else f'TOME CARDS · CHASE INDEX · {md(END).upper()}'

social = f"""<!doctype html><html><head><meta charset="utf-8"><style>{FONTS}
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{width:1080px;height:1080px}}
.c{{position:relative;width:1080px;height:1080px;overflow:hidden;padding:48px 48px 0 48px;background:{CREAM};color:{INK};font-family:'Source Sans 3',sans-serif}}
.brand{{display:flex;align-items:center;gap:16px;height:64px}}
.brand img{{width:64px;height:64px}}
.brand span{{font-family:'EB Garamond',serif;font-weight:700;font-size:37px;letter-spacing:.06em;color:{GREEN}}}
.eb{{margin-top:30px;font-weight:600;font-size:21px;letter-spacing:.06em;color:{GOLDD}}}
.h{{font-family:'EB Garamond',serif;font-weight:700;font-size:54px;color:{GREEN};line-height:1.05;margin-top:12px;letter-spacing:-.005em}}
.sub{{font-size:24px;color:#333;line-height:1.38;margin-top:2px}}
.chart{{margin-top:26px}}
.strip{{display:flex;margin-top:14px;background:#1c1c1c;color:#fff;padding:18px 28px}}
.strip div{{flex:1}}
.strip .k{{font-weight:700;font-size:16px;letter-spacing:.06em;color:{GOLD}}}
.strip .n{{font-family:'EB Garamond',serif;font-weight:700;font-size:40px;line-height:1.1;margin-top:4px}}
.strip .n small{{font-family:'Source Sans 3',sans-serif;font-weight:600;font-size:20px;margin-left:8px;color:#e4e4e4}}
.fn2{{position:absolute;left:48px;right:48px;top:918px;font-size:18px;color:#8a8a84;line-height:1.4}}
.foot{{position:absolute;left:48px;right:48px;top:1003px;padding-top:18px;font-size:21px;border-top:1.5px solid #d8d8cf;color:#8a8a84}}
</style></head><body><div class="c">
<div class="brand"><img src="file://{CARDS}/logo.png"><span>TOME COLLECTIVE</span></div>
<div class="eb">{eyebrow}</div>
<div class="h">{head}</div>
<div class="sub">Each line starts at 100 on {md(START)}, so you can compare direction, not price.</div>
<div class="chart">{chart(984, 470, 64, 196, 20, 44, 20)}</div>
<div class="strip"><div><div class="k">POKÉMON CHASE INDEX</div><div class="n">{lvl}<small>points</small></div></div><div><div class="k">WEEK</div><div class="n">{neg(D['pokemon_week_pct'])}</div></div><div><div class="k">30 DAYS</div><div class="n">{neg(chg['pokemon'])}</div></div></div>
<div class="fn2">{METHOD}</div>
<div class="foot">@tomecollective &nbsp;·&nbsp; tomecollective.com</div>
</div></body></html>"""

email = f"""<!doctype html><html><head><meta charset="utf-8"><style>{FONTS}
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{width:1200px;height:700px}}
.c{{width:1200px;height:700px;padding:36px 40px 0 40px;background:{CREAM};color:{INK};font-family:'Source Sans 3',sans-serif}}
.eb{{font-weight:600;font-size:22px;letter-spacing:.06em;color:{GOLDD}}}
.h{{font-family:'EB Garamond',serif;font-weight:700;font-size:44px;color:{GREEN};line-height:1.1;margin-top:8px}}
.chart{{margin-top:18px}}
.fn{{font-size:19px;color:#8a8a84;margin-top:6px}}
</style></head><body><div class="c">
<div class="eb">THREE GAMES, LAST 30 DAYS · EACH LINE STARTS AT 100 ON {md(START).upper()}</div>
<div class="h">{head}</div>
<div class="chart">{chart(1120, 500, 64, 236, 20, 44, 21)}</div>
<div class="fn">Pokémon: Tome Chase Index. Lorcana and One Piece: Tome estimates. A record of past prices, not advice.</div>
</div></body></html>"""

os.makedirs(a.outdir, exist_ok=True)
open(os.path.join(a.outdir, f'chase3-social-{END}.html'), 'w').write(social)
open(os.path.join(a.outdir, f'chase3-email-{END}.html'), 'w').write(email)
print(json.dumps({'end': END, 'headline': head, 'pokemon_level': lvl, 'week': neg(D['pokemon_week_pct']),
                  'pokemon_30d': neg(chg['pokemon']), 'lorcana_30d': neg(chg['lorcana']), 'onepiece_30d': neg(chg['onepiece'])}, ensure_ascii=False))
