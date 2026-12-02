"""Build the Historic optimizer slates for a whole run from Top Shot's public contest schedule.

    set TOME_SUB=sub_...                         (your Beehiiv subscription id; the Worker's read gate)
    python build_historic_run.py > historic-optimizer-data.json
    python build_historic_run.py --dataset current.json > historic-optimizer-data.json   (offline: use a saved dataset)
    python build_historic_run.py --run-id run-fb-historic-2026-11-30-v2                  (a specific run; default = newest)
    python build_historic_run.py --dataset current.json --schedule run4-schedule.json   (slates from a date -> teams file
                                                                                         instead of Top Shot's page)
    ... --replace                                                                        (old behaviour: drop every existing slate)

MERGE (default): slates already in the dataset are kept exactly as they are -- in particular the day-by-day slates built from
the roster paste, whose pools are the players actually listed on Top Shot. Only dates the dataset has no slate for are added
(pool = every legend on the teams playing). Nothing is removed, so this is safe to run after the daily upload and before it.

Why: the Historic tab shows the slates in the optimizer dataset. build_historic_day.py makes ONE slate from the
roster-builder paste; this makes every day of a run at once, so a new run's tabs exist before it starts.

How it works:
  1. downloads the current optimizer dataset from the Worker (or reads --dataset),
  2. reads Top Shot's PUBLIC Historic page (no sign-in): it lists every contest of the run with its games,
  3. for each contest: date = ET date of its lock (the last tip), teams = the teams in its games, pool = every
     dataset player on those teams (the dataset holds the 5 Historic legends per team),
  4. replaces the slates with that run's slates, keeping all players, prices and observed-game history untouched.

Prices (rp/avg) still come from the daily roster-builder paste (build_historic_day.py); run this first, then run
that one on each game day to reprice. NOTE: build_historic_day.py REPLACES the slates with a single one, so on
game days upload its output only after you have saved the run's slates, or re-run this script afterwards.
Unmapped team ids or teams with no players are reported on stderr and never silently dropped.
"""
import argparse, json, os, re, sys, urllib.request
from datetime import datetime, timedelta, timezone


def _nth_sunday(year, month, n):
    d = datetime(year, month, 1)
    d += timedelta(days=(6 - d.weekday()) % 7)  # first Sunday
    return d + timedelta(weeks=n - 1)


def to_et(ts):
    """Unix seconds -> naive US Eastern datetime. Self-contained: Windows Python ships no time zone database
    (zoneinfo needs the tzdata package), so apply the US rule directly: DST runs from 2:00 AM local on the
    second Sunday of March to 2:00 AM local on the first Sunday of November."""
    u = datetime.fromtimestamp(ts, timezone.utc).replace(tzinfo=None)
    start = _nth_sunday(u.year, 3, 2).replace(hour=7)   # 2:00 EST = 07:00 UTC
    end = _nth_sunday(u.year, 11, 1).replace(hour=6)    # 2:00 EDT = 06:00 UTC
    return u - timedelta(hours=4 if start <= u < end else 5)

WORKER = os.environ.get("FASTBREAK_WORKER", "https://tome-fastbreak-refresh.tomecollective.workers.dev")
PAGE = "https://nbatopshot.com/fastbreak?league=simulation"
UA = "Mozilla/5.0 TomeHistoric/1.0"

# NBA team id -> abbreviation (the ids Top Shot's contests use).
TEAMS = {
    1610612737: "ATL", 1610612738: "BOS", 1610612739: "CLE", 1610612740: "NOP", 1610612741: "CHI",
    1610612742: "DAL", 1610612743: "DEN", 1610612744: "GSW", 1610612745: "HOU", 1610612746: "LAC",
    1610612747: "LAL", 1610612748: "MIA", 1610612749: "MIL", 1610612750: "MIN", 1610612751: "BKN",
    1610612752: "NYK", 1610612753: "ORL", 1610612754: "IND", 1610612755: "PHI", 1610612756: "PHX",
    1610612757: "POR", 1610612758: "SAC", 1610612759: "SAS", 1610612760: "OKC", 1610612761: "TOR",
    1610612762: "UTA", 1610612763: "MEM", 1610612764: "WAS", 1610612765: "DET", 1610612766: "CHA",
}
MARKER = '{"$typeName":"atlas.v1.Contest","id":"'


def balanced(s, i):
    depth, in_str, j = 0, False, i
    while j < len(s):
        c = s[j]
        if in_str:
            if c == "\\": j += 2; continue
            if c == '"': in_str = False
        elif c == '"': in_str = True
        elif c in "{[": depth += 1
        elif c in "}]":
            depth -= 1
            if not depth: return s[i:j + 1]
        j += 1
    return None


def secs(t):
    if t is None: return None
    v = t.get("seconds", t) if isinstance(t, dict) else t
    try: return int(str(v).lstrip("$n"))
    except ValueError: return None


def parse_schedule(html):
    h = html
    for _ in range(4):
        if MARKER in h: break
        h = re.sub(r'\\(["\\/])', r"\1", h)
    out, seen, at = [], set(), h.find(MARKER)
    while at != -1:
        txt = balanced(h, at)
        if txt:
            try:
                c = json.loads(txt)
                if str(c.get("id", "")).startswith("run-fb-historic-") and isinstance(c.get("slateGames"), list) and c["id"] not in seen:
                    seen.add(c["id"])
                    games = [(str(g.get("homeTeamId", "")), str(g.get("awayTeamId", ""))) for g in c["slateGames"]]
                    starts = [secs(g.get("scheduledAt")) for g in c["slateGames"] if secs(g.get("scheduledAt"))]
                    lock = secs(c.get("locksAt")) or (max(starts) if starts else None)
                    out.append({"id": c["id"], "run": c.get("runId"), "name": c.get("name") or c["id"], "lock": lock, "games": games})
            except json.JSONDecodeError:
                pass
        at = h.find(MARKER, at + len(MARKER))
    return sorted(out, key=lambda c: c["lock"] or 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset"); ap.add_argument("--run-id"); ap.add_argument("--page-file"); ap.add_argument("--schedule"); ap.add_argument("--replace", action="store_true")
    a = ap.parse_args()

    if a.dataset:
        D = json.load(open(a.dataset, encoding="utf-8"))
    else:
        sub = os.environ.get("TOME_SUB", "")
        if not sub: sys.exit("set TOME_SUB to your subscription id (sub_...), or pass --dataset")
        req = urllib.request.Request(f"{WORKER}/api/fastbreak/historic/optimizer", headers={"X-Tome-Sub": sub, "User-Agent": UA})
        D = json.load(urllib.request.urlopen(req, timeout=90))

    sched = None
    if a.schedule:
        sched = json.load(open(a.schedule, encoding="utf-8"))["dates"]
        run, contests = a.schedule, []
    else:
        html = open(a.page_file, encoding="utf-8").read() if a.page_file else urllib.request.urlopen(urllib.request.Request(PAGE, headers={"User-Agent": UA}), timeout=90).read().decode("utf-8", "replace")
        contests = parse_schedule(html)
        if not contests: sys.exit("no Historic contests found on Top Shot's page (layout changed?)")
        run = a.run_id or max(contests, key=lambda c: c["lock"] or 0)["run"]
        contests = [c for c in contests if c["run"] == run]
        if not contests: sys.exit(f"run {run} not found on the page")

    by_team = {}
    for p in D["players"]: by_team.setdefault(p.get("t", ""), []).append(p["n"])
    slates, problems = [], []
    if sched is not None:
        for date, teams in sorted(sched.items()):
            if not teams:
                problems.append(f"{date}: no teams listed, so no slate was built for it")
                continue
            teams = sorted(set(teams))
            pool = []
            for t in teams:
                if not by_team.get(t): problems.append(f"{date}: no players in the dataset for {t}")
                pool += by_team.get(t, [])
            d = datetime.strptime(date, "%Y-%m-%d")
            slates.append({"label": f"{d.strftime('%a')}, {d.strftime('%b')} {d.day}", "date": date, "teams": teams, "players": pool})
    for c in contests:
        teams = []
        for pair in c["games"]:
            for tid in pair:
                ab = TEAMS.get(int(tid)) if tid.isdigit() else None
                if ab is None: problems.append(f"{c['name']}: unmapped team id {tid}"); continue
                if ab not in teams: teams.append(ab)
        pool = []
        for t in teams:
            if not by_team.get(t): problems.append(f"{c['name']}: no players in the dataset for {t}")
            pool += by_team.get(t, [])
        date = to_et(c["lock"]).strftime("%Y-%m-%d")
        d = datetime.strptime(date, "%Y-%m-%d")
        label = f"{d.strftime('%a')}, {d.strftime('%b')} {d.day}"  # same style as the existing slates, e.g. "Mon, Nov 16"
        slates.append({"label": label, "date": date, "teams": sorted(teams), "players": pool})

    if not a.replace:
        have = {s.get("date"): s for s in D.get("slates", []) if s.get("date")}
        kept = [s for s in D.get("slates", [])]
        added = [s for s in slates if s["date"] not in have]
        skipped = [s["date"] for s in slates if s["date"] in have]
        D["slates"] = sorted(kept + added, key=lambda s: (s.get("date") or "9999", s.get("label") or ""))
        if skipped: sys.stderr.write("kept existing slate for: " + ", ".join(skipped) + "\n")
        slates = added
    else:
        D["slates"] = slates
    D["updated"] = to_et(int(datetime.now(timezone.utc).timestamp())).strftime("%Y-%m-%d")
    D.pop("_prepared", None); D.pop("shift", None)
    for p in D["players"]:
        for k in ("mean", "blend", "n_games"): p.pop(k, None)
    sys.stderr.write(f"run {run}: {len(slates)} slate(s) {'built' if a.replace else 'added'}; dataset now has {len(D['slates'])}\n")
    for s in slates: sys.stderr.write(f"  {s['date']}  {len(s['teams'])} teams  {len(s['players'])} players\n")
    for pr in problems: sys.stderr.write("WARNING: " + pr + "\n")
    json.dump(D, sys.stdout, indent=1)


main()
