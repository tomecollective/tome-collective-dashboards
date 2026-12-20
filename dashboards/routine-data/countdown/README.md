# Countdown card (Tome Sports, Issues 91 to 100)

Renderer for the daily 4pm CT countdown social post: today's claim status and tomorrow's preview.
Used by the daily countdown routine (Dec 20 to 28, 2026), which has no project folder and clones this repo.

    pip install pillow
    python3 card.py input.json out.png

input.json holds the countdown number, issue, date, claim status (c = claimed, o = still open, in A, B, C order),
and today's and tomorrow's Moments as [name, league or set, tier]. Player names are not kept in this public repo.
Fonts: EB Garamond and Source Sans 3 (SIL Open Font License), converted to TTF.
