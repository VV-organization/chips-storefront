#!/usr/bin/env bash
# Build in disposable directories so the measurement never writes to either source tree.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/chips-parity-build.XXXXXX")
out=${PARITY_OUT:-$(mktemp -d "${TMPDIR:-/tmp}/chips-parity-report.XXXXXX")}
mkdir -p "$out"
out=$(cd "$out" && pwd)
pids=()
cleanup() {
  for pid in "${pids[@]:-}"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
  done
  rm -rf "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
ref=$(git -C "$root" rev-parse 'fa74061^{commit}')
export NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_BASE_PATH='' NEXT_PUBLIC_STATIC_EXPORT=false
echo "Report $out"
(cd "$here" && find . \
  \( -path './node_modules' -o -path './.*' \) -prune -o \
  -type f \( -name '*.mjs' -o -name '*.json' -o -name '*.sh' \) -exec shasum -a 256 {} + | LC_ALL=C sort -k2) > "$out/harness.inputs.sha256"
export PARITY_HARNESS_HEAD
PARITY_HARNESS_HEAD=$(git -C "$root" rev-parse HEAD)
git -C "$root" archive "$ref" frontend | tar -x -C "$scratch"
mv "$scratch/frontend" "$scratch/reference"
# Includes uncommitted local changes and new source files. Never copy local secrets.
head_at_copy=$(git -C "$root" rev-parse HEAD)
if [[ -n "${PARITY_CANDIDATE_REF:-}" ]]; then
  head_at_copy=$(git -C "$root" rev-parse "$PARITY_CANDIDATE_REF^{commit}")
  git -C "$root" archive "$head_at_copy" frontend | tar -x -C "$scratch"
  mv "$scratch/frontend" "$scratch/candidate"
else
  mkdir "$scratch/candidate"
  rsync -a --exclude node_modules --exclude .next --exclude out --exclude '.env*' --exclude '*.tsbuildinfo' "$root/frontend/" "$scratch/candidate/"
fi
# The item SSR reads this catalog from disk; match the legacy browser fetch fixture.
for role in candidate reference; do
  cp "$here/fixtures/catalog.json" "$scratch/$role/public/catalog-data/cs2.json"
  for game in rust tf2; do cp "$here/fixtures/$game.json" "$scratch/$role/public/catalog-data/$game.json"; done
  # Both generations now see the same description for local files and browser reads.
  node "$here/write-details.mjs" "$scratch/$role/public/catalog-data/details"
  (cd "$scratch/$role" && find src public -type f -exec shasum -a 256 {} + | LC_ALL=C sort) > "$out/$role.inputs.sha256"
done
node "$here/fixture-server.mjs" > "$out/fixture.log" 2>&1 &
pids+=("$!")
for attempt in {1..100}; do
  if [[ -s "$out/fixture.log" ]]; then break; fi
  sleep .1
done
export CHIPS_BACKEND_ORIGIN
CHIPS_BACKEND_ORIGIN=$(head -1 "$out/fixture.log")
[[ "$CHIPS_BACKEND_ORIGIN" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || { cat "$out/fixture.log"; exit 2; }
for role in reference candidate; do
  dir="$scratch/$role"
  log="$out/$role.build.log"
  (cd "$dir" && npm ci --prefer-offline --no-audit --no-fund && npm run build) > "$log" 2>&1 || { tail -60 "$log"; exit 2; }
  # Next reports the OS-assigned port on stdout; no fixed port or existing listener is reused.
  (cd "$dir" && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 0) > "$out/$role.server.log" 2>&1 &
  pids+=("$!")
  port=''
  for attempt in {1..160}; do
    port=$(sed -nE 's@.*http://127\.0\.0\.1:([0-9]+).*@\1@p' "$out/$role.server.log" | head -1)
    if [[ -n "$port" ]] && curl -fsS -o /dev/null "http://127.0.0.1:$port/"; then break; fi
    if ! kill -0 "$!" 2>/dev/null; then cat "$out/$role.server.log"; exit 2; fi
    sleep .25
  done
  [[ -n "$port" ]] || { cat "$out/$role.server.log"; exit 2; }
  if [[ "$role" == reference ]]; then reference="http://127.0.0.1:$port"; else candidate="http://127.0.0.1:$port"; fi
done
result=0
runner=measure.mjs
if [[ -n "${PARITY_SHARDS:-}" ]]; then runner=shards.mjs; fi
PARITY_REF="$ref" PARITY_HEAD="$head_at_copy" \
  node "$here/$runner" "$reference" "$candidate" "$out" "$@" || result=$?
if grep -q '^Missing SSR fixture' "$out/fixture.log"; then
  cat "$out/fixture.log"
  result=2
fi
if [[ -f "$out/summary.json" ]]; then
  node "$here/inspect.mjs" "$out" | gzip -c > "$out/computed.tsv.gz"
fi
(cd "$out" && find . -type f \( -name '*.png' -o -name '*.json' -o -name '*.gz' -o -name '*.inputs.sha256' \) -exec shasum -a 256 {} + | LC_ALL=C sort -k2 > SHA256SUMS)
exit "$result"
