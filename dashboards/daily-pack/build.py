#!/usr/bin/env python3
"""Joins src/ into one page. Run: python3 build.py
daily-pack.html           the private preview, with test tools, saved on the device only
worker/public/index.html  the live page: accounts on, test tools taken out
worker/worker.mjs         the server: config, engine, round, the card art, share and api"""
import base64, pathlib, re
root = pathlib.Path(__file__).parent; rd = lambda p: (root/p).read_text()
b64 = lambda p, m: f"data:{m};base64," + base64.b64encode((root/p).read_bytes()).decode()
fonts = f'@font-face{{font-family:"Titan One";src:url({b64("fonts/f1.woff2","font/woff2")}) format("woff2")}}\n@font-face{{font-family:Fredoka;font-weight:400 700;src:url({b64("fonts/f2.woff2","font/woff2")}) format("woff2")}}\n'
html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Playbook and Shot Clock | Tome Collective</title>
<meta name="claude:search" content="A free daily card pack game by Tome Collective. Open a pack of five city cards each day, collect base, uncommon, rare and legendary cards and five special matchup cards, fill a 120 card binder each season, trade spares for packs, keep a streak and play a hoop game for the weekly leaderboard. Bright striped collectible card game with chunky lettering.">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#2DBE8C">
<!-- SETTINGS: names, pull rates, streaks, seasons and mini game numbers are all in this first script -->
<script>
{rd("src/config.js")}</script>
<style>
{fonts}{rd("src/style.css")}</style></head><body data-view="packs">
{rd("src/body.html")}<script>
const LOGO = "{b64("src/logo.webp","image/webp")}";
{rd("src/engine.js")}
{rd("src/round.js")}
{rd("src/art.js")}
{rd("src/glass.js")}
{rd("src/stories.js")}
{rd("src/facts.js")}
{rd("src/app.js")}</script></body></html>
'''
(root/"daily-pack.html").write_text(html); print("preview", len(html)//1024, "KB")
def swap(s, a, b, n=1):
    assert s.count(a) == n, a; return s.replace(a, b)
live = swap(swap(html, "ACCOUNTS: false,", "ACCOUNTS: true, "), "SHOW_TEST_TOOLS: true,", "SHOW_TEST_TOOLS: false,")
live, a = re.subn(r"[ \t]*<!-- TEST TOOLS START.*?TEST TOOLS END -->\n", "", live, flags=re.S)
live, b = re.subn(r"[ \t]*/\* TEST TOOLS START \*/.*?/\* TEST TOOLS END \*/\n", "", live, flags=re.S); assert (a, b) == (1, 1)
(root/"worker/public/index.html").write_text(live); print("live", len(live)//1024, "KB")
(root/"worker/worker.mjs").write_text("// Built from src/ by build.py. Don't edit by hand.\n" + rd("src/config.js") + rd("src/engine.js") + rd("src/round.js")
  + 'const LOGO = "";\n' + "".join(rd(f"src/{f}.js") for f in ("art", "glass", "stories", "share", "api")))  # the card art is here too, for the share pictures
(root/"worker/public/share").mkdir(exist_ok=True)
for f in ("f1", "f2"): (root/f"worker/public/share/{f}.woff2").write_bytes((root/f"fonts/{f}.woff2").read_bytes())
