# Weekly three-game Chase chart

Pokémon = published Tome Chase Index. Lorcana and One Piece = Tome estimates: top 50 cards by day-one price
among cards priced all 31 days; each day the trimmed mean (drop 5 high, 5 low) of price / day-one price.
All three rebased to 100 on day one (30-day window ending the given date).

Why it lives here: scheduled routine runs get no project folder (`/mnt/project-files` is missing in them),
so the Dec 19 run stopped. The repo is public, and a routine's sandbox can `git clone` it and reach the npm
registry, so the Saturday routine clones this folder fresh each run. Fonts and logo are in `assets/`.

Steps for date T (YYYY-MM-DD):
1. Data: run chase3.sql (drop "--" lines) through the D1 MCP tool with params [T]; save the `data` value to data-T.json.
   (The shell can't reach workers.dev; D1 only via the MCP tool.)
2. Render: WORK_DIR=/tmp/chase3/work bash render.sh data-T.json OUTDIR --issue N
   -> chase3-social-T.png (1080x1080) and chase3-email-T.png (1200x700). First run npm-installs
   puppeteer-core + @sparticuz/chromium into WORK_DIR.
   build_chase3.py prints "STOP: ..." and exits 2 if any series is short, cards < 40, or the index isn't dated T.
3. Tome Cards: fill tome-cards-section.html and insertAfter the "Numbers as of each report's data cutoff" paragraph.
4. Captions + Saturday routine: see routine-prompt.md (the prompt the routine should carry).

Checked Dec 12, 2026: data-2026-12-12.json reproduces the Dec 12 chart exactly (Pokémon 96.21, Lorcana 96.49,
One Piece 96.82; 50 cards each; week -0.05%). test/ holds the rendered output.
Checked Dec 20, 2026 from a copy outside the project folder, with a fresh npm install: the Dec 12 data renders
pixel-identical to test/, and live D1 data for Dec 19 renders (Pokémon −2.7%, Lorcana −3.9%, One Piece −4.6%).
