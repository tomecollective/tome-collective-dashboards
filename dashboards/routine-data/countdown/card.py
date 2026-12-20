# Tome Sports countdown card (4pm CT post): today's claim status + tomorrow's preview.
# Self-contained PIL renderer for the daily countdown routine (Dec 20-28, 2026).
# Player names are NOT stored in this public repo; they come from input.json.
# Usage: python3 card.py input.json out.png   (needs Pillow: pip install pillow)
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
GREEN, CREAM, GOLDD, INK, GOLD = '#0D7959', '#FEFFEF', '#7A5A06', '#1a1a1a', '#FFB515'
W = H = 1080
PAD = 48
S = 2  # supersample factor: draw at 2x, downscale (fixes small-size hinting gaps)

class _D:
    def __init__(self, d): self.d = d
    def text(self, xy, s, font=None, fill=None, anchor=None):
        self.d.text((xy[0] * S, xy[1] * S), s, font=font, fill=fill, anchor=anchor)
    def rectangle(self, box, fill=None, outline=None, width=1):
        self.d.rectangle([v * S for v in box], fill=fill, outline=outline, width=width * S)
    def rounded_rectangle(self, box, radius=0, fill=None, outline=None, width=1):
        self.d.rounded_rectangle([v * S for v in box], radius=radius * S, fill=fill, outline=outline, width=width * S)

def new(bg):
    img = Image.new('RGB', (W * S, H * S), bg)
    return img, _D(ImageDraw.Draw(img))

def save(img, out):
    img.resize((W, H), Image.LANCZOS).save(out)

_fc = {}
def F(fam, w, size):
    key = (fam, w, size)
    if key not in _fc:
        fn = {'eb': f'eb-garamond-latin-{w}-normal.ttf', 'ss': f'source-sans-3-latin-{w}-normal.ttf'}[fam]
        _fc[key] = ImageFont.truetype(os.path.join(HERE, 'fonts', fn), size * S)
    return _fc[key]

def tw(s, font, ls=0.0):
    if not ls:
        return font.getlength(s) / S
    return (sum(font.getlength(c) for c in s) + ls * font.size * max(len(s) - 1, 0)) / S

def text(d, x, top, s, font, fill, lh=None, ls=0.0, right=False):
    """Draw s with its CSS line box starting at `top`. Returns width."""
    a, de = font.getmetrics()
    a, de = a / S, de / S
    lh = lh or (a + de)
    base = top + (lh - (a + de)) / 2 + a
    w = tw(s, font, ls)
    if right:
        x = x - w
    if not ls:
        d.text((x, base), s, font=font, fill=fill, anchor='ls')
    else:
        cx = x
        for c in s:
            d.text((cx, base), c, font=font, fill=fill, anchor='ls')
            cx += (font.getlength(c) + ls * font.size) / S
    return w

def wrap(s, font, width):
    lines, cur = [], ''
    for word in s.split(' '):
        t = (cur + ' ' + word).strip()
        if tw(t, font) <= width or not cur:
            cur = t
        else:
            lines.append(cur); cur = word
    if cur:
        lines.append(cur)
    return lines

def para(d, x, top, s, font, fill, width, lh):
    ls = wrap(s, font, width)
    for i, line in enumerate(ls):
        text(d, x, top + i * lh, line, font, fill, lh)
    return len(ls) * lh

def brand(img, d, color):
    logo = Image.open(os.path.join(HERE, 'logo.png')).convert('RGBA').resize((64, 64), Image.LANCZOS)
    logo = Image.open(os.path.join(HERE, 'logo.png')).convert('RGBA').resize((64 * S, 64 * S), Image.LANCZOS)
    img.paste(logo, (PAD * S, PAD * S), logo)
    text(d, PAD + 80, PAD, 'TOME COLLECTIVE', F('eb', 700, 37), color, lh=64, ls=0.06)


import sys
WORD = {1: 'One', 2: 'Two', 3: 'Three'}


def rows(d, y, items, status=None):
    for i, (name, sub, tier) in enumerate(items):
        text(d, PAD, y, name, F('eb', 600, 34), INK, lh=44)
        nw = tw(name, F('eb', 600, 34))
        text(d, PAD + nw + 14, y + 12, sub.upper() + '  ·  ' + tier.upper(), F('ss', 600, 16), '#8a8a84', lh=22, ls=0.06)
        if status is not None:
            claimed = status[i] == 'c'
            lab = 'CLAIMED' if claimed else 'STILL OPEN'
            f = F('ss', 700, 17)
            bw = tw(lab, f, 0.08) + 28
            x1 = W - PAD; x0 = x1 - bw
            if claimed:
                d.rectangle([x0, y + 6, x1, y + 38], fill=GREEN); col = '#ffffff'
            else:
                d.rectangle([x0, y + 6, x1, y + 38], outline=GREEN, width=2); col = GREEN
            text(d, x0 + 14, y + 11, lab, f, col, lh=22, ls=0.08)
        y += 52
    return y

TIERS = {91: 'C', 92: 'C', 93: 'C', 94: 'C', 95: 'RD', 96: 'RD', 97: 'RD', 98: 'R', 99: 'R', 100: 'R'}

def bar(d, y, issue):
    gap = 10; bw = (W - 2 * PAD - gap * 9) / 10; bh = 74
    for i in range(10):
        num = 91 + i
        x0 = PAD + i * (bw + gap)
        if num == issue:
            d.rectangle([x0, y, x0 + bw, y + bh], fill=GREEN); fc, tc = '#ffffff', '#cfe8dd'
        elif num < issue:
            d.rectangle([x0, y, x0 + bw, y + bh], fill='#e7e7dc'); fc, tc = '#8a8a84', '#8a8a84'
        else:
            d.rectangle([x0, y, x0 + bw, y + bh], outline='#c9c9bd', width=2); fc, tc = INK, '#8a8a84'
        f1 = F('eb', 700, 30)
        text(d, x0 + (bw - tw(str(num), f1)) / 2, y + 8, str(num), f1, fc, lh=36)
        f2 = F('ss', 600, 15)
        text(d, x0 + (bw - tw(TIERS[num], f2, 0.06)) / 2, y + 46, TIERS[num], f2, tc, lh=20, ls=0.06)
    y += bh + 10
    text(d, PAD, y, 'C = Common   ·   RD = Rookie Debut   ·   R = Rare', F('ss', 400, 17), '#8a8a84', lh=22)
    return y + 22

def card(out, n, issue, date, status, today, nxt):
    k = sum(1 for s in status if s == 'c'); tot = len(today)
    img, d = new(CREAM)
    brand(img, d, GREEN)
    y = PAD + 64 + 26
    text(d, PAD, y, 'Countdown to Issue 100', F('eb', 700, 66), GREEN, lh=72)
    y += 72 + 2
    text(d, PAD, y, f'TOME SPORTS  ·  ISSUE {issue}  ·  {date.upper()}', F('ss', 700, 19), GOLDD, lh=26, ls=0.06)
    y += 26 + 18
    y = bar(d, y, issue)
    y += 20
    head = (f'All {WORD[tot].lower()} Issue {issue} Moments are claimed.' if k == tot else
            f'{k} of {tot} Issue {issue} Moments are claimed.' if k else f'No Issue {issue} Moments claimed yet.')
    text(d, PAD, y, head, F('eb', 700, 38), INK, lh=44)
    y += 44 + 14
    text(d, PAD, y, f"TODAY'S ISSUE {issue}", F('ss', 600, 17), '#8a8a84', lh=22, ls=0.08)
    y += 28; d.rectangle([PAD, y, W - PAD, y + 1], fill='#d8d8cf'); y += 10
    y = rows(d, y, today, status)
    if nxt:
        y += 8
        text(d, PAD, y, f"HIDDEN IN TOMORROW'S ISSUE {issue + 1}", F('ss', 600, 17), '#8a8a84', lh=22, ls=0.08)
        y += 28; d.rectangle([PAD, y, W - PAD, y + 1], fill='#d8d8cf'); y += 10
        y = rows(d, y, nxt)
    para(d, PAD, 940, 'In the email edition only, at 8am CT. Free newsletter, no purchase needed, one Moment per reader per issue. Nothing to do with our leans or results.',
         F('ss', 400, 19), '#8a8a84', W - 2 * PAD, 26)
    d.rectangle([PAD, 1003, W - PAD, 1004], fill='#d8d8cf')
    text(d, PAD, 1021, '@tomecollective  ·  Subscribe free at read.tomecollective.com', F('ss', 400, 21), '#8a8a84', lh=28)
    save(img, out)
    print('bottom', y)

if __name__ == '__main__':
    import json
    a = sys.argv
    if len(a) != 3:
        sys.exit('usage: python3 card.py input.json out.png')
    j = json.load(open(a[1]))
    # input.json: {"n": 10, "issue": 91, "date": "Sun, Dec 20", "status": "c,c,o",
    #   "today": [["Name", "WNBA", "Common"], ...], "next": [[...], ...] or []}
    st = j['status'].split(',')
    today = [tuple(x) for x in j['today']]
    nxt = [tuple(x) for x in j.get('next') or []]
    if len(st) != len(today) or any(s not in ('c', 'o') for s in st):
        sys.exit('STOP: status must list c or o for each of today\'s Moments')
    card(a[2], int(j['n']), int(j['issue']), j['date'], st, today, nxt or None)
