#!/usr/bin/env bash
# Compila la app de las pruebas E2E (ADR 0098) en dist/e2e/evocoach-e2e.apk. La lanza el CI (`.github/workflows/e2e.yml`) y no usa EAS.
# Es la variante `development` (el `appId` de los flujos) en modo `release`: el JavaScript va dentro y sin el lanzador del cliente de desarrollo.
set -euo pipefail
cd "$(dirname "$0")/../.."

set -a
source e2e/app.env
set +a
export APP_VARIANT=development E2E_BUILD=1

npx expo prebuild --platform android --no-install

# x86_64: la arquitectura del emulador. El «lint» de Android no mira nada de lo que prueban los flujos y tarda minutos.
(
  cd android
  ./gradlew :app:assembleRelease \
    -PreactNativeArchitectures=x86_64 \
    -Dorg.gradle.jvmargs='-Xmx5g -XX:MaxMetaspaceSize=1g' \
    -x lintVitalAnalyzeRelease -x lintVitalReportRelease -x lintVitalRelease
)

mkdir -p dist/e2e
cp android/app/build/outputs/apk/release/app-release.apk dist/e2e/evocoach-e2e.apk
ls -l dist/e2e
