#!/usr/bin/env bash
# Builds and renders the weekly three-game Chase chart.
# Usage: render.sh DATA.json OUTDIR [--issue N]
# Installs puppeteer-core + @sparticuz/chromium into a temp work dir the first time (needs internet).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="$1"; OUT="$2"; shift 2
WORK="${WORK_DIR:-${TMPDIR:-/tmp}/tome-chase3-build}"
mkdir -p "$WORK" "$OUT"
python3 "$HERE/build_chase3.py" "$DATA" "$WORK" "$@"
END="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["end"])' "$DATA")"
cp "$HERE/shot3.mjs" "$WORK/shot3.mjs"
cd "$WORK"
if [ ! -d node_modules/@sparticuz/chromium ]; then
  [ -f package.json ] || echo '{"name":"chase3","private":true,"type":"module"}' > package.json
  npm install --no-audit --no-fund puppeteer-core@^23 @sparticuz/chromium@^131 >/dev/null
fi
W=1080 H=1080 node shot3.mjs "$WORK" "$OUT" "chase3-social-$END"
W=1200 H=700 node shot3.mjs "$WORK" "$OUT" "chase3-email-$END"
ls -la "$OUT"/chase3-*-"$END".png
