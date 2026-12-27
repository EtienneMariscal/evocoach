# 0098 · Los flujos E2E, cada noche en el CI

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T10.4 («Suite E2E completa en CI», aceptación: «6–8 flujos estables»). Sin migración, sin dependencias de `npm` y sin builds de EAS.

## Contexto

Los seis flujos de Maestro (ADR 0025) se escribieron con la documentación delante y **ninguno se había ejecutado nunca**: hacían falta Maestro, un móvil conectado y una app instalada. Una prueba de Jest vigila que
sus textos y sus `testID` existan, pero no que el recorrido funcione.

El plan (§9.3) proponía EAS Workflows o Maestro Cloud. Los dos gastan cuota de una cuenta (hay 15 builds de Android al mes) o cuestan dinero.

## Decisión

**1. Todo en GitHub Actions (`.github/workflows/e2e.yml`).** El repositorio es público, así que las máquinas de GitHub son gratis, y sus emuladores de Android van acelerados. Un job compila la app una vez y otro por
flujo la prueba, los seis a la vez, **cada uno con su base recién sembrada y su emulador**: ninguno depende de lo que dejó otro y un fallo no esconde los demás.

**2. Una app solo para esto (`E2E_BUILD=1`, `e2e/ci/build-app.sh`).** Es la variante `development`, la del `appId` de los flujos, compilada en modo `release`: el mismo código minificado que llega a un móvil y sin el
lanzador del cliente de desarrollo. Se diferencia en dos cosas:

- Permite `http` (`plugins/with-local-http.cjs`), que Android prohíbe en una `release`: Supabase local no tiene `https`.
- No busca actualizaciones (ADR 0088), para no depender de internet.

`app.config.ts` rechaza `E2E_BUILD` en cualquier otra variante y en EAS: no puede acabar en una app que se instale. Tampoco cambia la versión nativa de las demás.

**3. El emulador llama a su máquina por `10.0.2.2`.** Eso pasa por su red simulada, y el modo avión la corta. El flujo sin conexión, que en un móvil por USB exigía una Wi-Fi compartida, aquí corre como los demás.

**4. Cuándo corre**: cada noche, a mano, y en los PR que tocan los flujos o cómo se compila la app. En todos los PR no: añadiría unos quince minutos a cada uno. Una prueba exige que el workflow lance todos los flujos de `e2e/`.

**5. Sin reintentos.** Si un flujo falla una de cada diez noches, hay que verlo. Cada pasada deja 7 días las capturas, el registro de Maestro y el del emulador. Solo hay datos de la semilla.

**6. Nada de terceros sin fijar.** Maestro va por versión y huella SHA-256 y la acción del emulador por su commit. El workflow no lleva ningún secreto.
