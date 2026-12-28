#!/usr/bin/env bash
# Lanza UN flujo de `e2e/` en el emulador ya arrancado y deja en dist/e2e/report lo que hace falta para entender un fallo.
#   bash e2e/ci/run-flow.sh invite-redeem
# `a11y-<parte>-<tamaño>` no es un flujo de Maestro, sino la revisión de accesibilidad de esa parte de la app (`e2e/a11y/audit.ts`).
set -euo pipefail
cd "$(dirname "$0")/../.."

flow="$1"
report=dist/e2e/report
mkdir -p "$report"

adb install -r dist/e2e/evocoach-e2e.apk
# En una máquina cargada, Android enseña «… no responde» de sus propias apps y ese aviso taparía la nuestra.
adb shell settings put global hide_error_dialogs 1
adb logcat -c

status=0
if [[ "$flow" == a11y-* ]]; then
  IFS=- read -r _ job size <<<"$flow"
  node e2e/a11y/audit.ts "$job" "$size" || status=$?
else
  maestro test "e2e/$flow.yaml" \
    --format junit --output "$report/$flow.xml" --test-output-dir "$report/maestro" || status=$?
fi

adb logcat -d >"$report/logcat.txt" || true
adb exec-out screencap -p >"$report/last-screen.png" || true
exit "$status"
