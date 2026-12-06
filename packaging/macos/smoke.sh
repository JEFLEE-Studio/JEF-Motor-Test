#!/usr/bin/env bash
set -euo pipefail
bundle=$1
version=$2
stage=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/jef-motor-smoke.XXXXXX")
launcher="$bundle/Contents/MacOS/JEF Motor Test"
cleanup() {
  if [[ -n ${worker:-} ]]; then kill "$worker" 2>/dev/null || true; wait "$worker" 2>/dev/null || true; fi
  rm -rf -- "$stage"
}
trap cleanup EXIT
"$launcher" --serve-for-test "$stage/data" >"$stage/port" &
worker=$!
for ((i=0;i<50;i++)); do
  [[ -s "$stage/port" ]] && break
  kill -0 "$worker"
  sleep 0.2
done
port=$(head -1 "$stage/port")
[[ "$port" =~ ^[0-9]+$ ]]
origin="http://127.0.0.1:$port"
curl -fsS --max-time 5 "$origin/api/health" | node -e 'const j=JSON.parse(require("fs").readFileSync(0)); if(j.version!==process.argv[1]||j.app!=="jef-motor-test"||j.usbFirmware!==null) process.exit(1)' "$version"
curl -fsS -o "$stage/index.html" --max-time 5 "$origin/"
grep -Fq 'data-platform="macos"' "$stage/index.html"
! grep -q 'usb-flash.js' "$stage/index.html"
curl -fsS -o "$stage/manual.html" --max-time 5 "$origin/manual.html"
grep -Fq 'macOS 使用说明' "$stage/manual.html"
curl -fsS -o /dev/null --max-time 5 "$origin/manual-images/wiring.png"
[[ $(curl -so /dev/null -w '%{http_code}' --max-time 5 "$origin/api/flash/status") == 404 ]]
[[ $(curl -so /dev/null -w '%{http_code}' --max-time 5 "$origin/api/esp32" -H 'Origin: https://example.invalid' -d '{}') == 403 ]]
curl -fsS --max-time 5 "$origin/api/esp32/connection" -H "Origin: $origin" -H 'Content-Type: application/json' -d '{"operation":"read"}' |
  node -e 'const j=JSON.parse(require("fs").readFileSync(0)); if(j.storage!=="session"||j.connection!==null)process.exit(1)'
kill "$worker"
wait "$worker" || true
worker=
for ((i=0;i<30;i++)); do
  if ! curl -fsS --max-time 1 "$origin/api/health" >/dev/null 2>&1; then
    echo 'macOS app bundle, local service, assets, and shutdown verified.'
    exit 0
  fi
  sleep 0.2
done
exit 1
