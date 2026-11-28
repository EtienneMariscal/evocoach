# 0013 · Cuota de builds de EAS y build de iOS pospuesto

- **Estado**: Aceptada
- **Fecha**: 2026-11-28
- **Tarea relacionada**: T0.12

## Contexto

T0.12 pedía tres cosas: un primer build de desarrollo instalado en el móvil, probar un build de simulador de iOS sin
cuenta de Apple y anotar las cuotas gratuitas de EAS.

- Hecho: build `2a28cae3` (Android, perfil `development`), instalado y abierto en el POCO X4 Pro 5G (PR #3).
- Cuota: el desarrollador consultó el panel de EAS el 2026-11-28 y dispone de **15 builds de Android y 15 de iOS**. Es un
  dato aportado por él: no se ha comprobado el periodo de renovación (se supone mensual) ni si ya descuenta el build
  `2a28cae3`.
- Sin iPhone ni Mac (ADR 0005), un build de simulador de iOS solo comprobaría que el proyecto compila: no se puede
  ejecutar en ningún sitio.

## Decisión

1. **T0.12 se cierra sin la prueba de build de simulador de iOS** (decisión del desarrollador el 2026-11-28). Queda
   **sin verificar** si EAS compila un perfil de simulador de iOS sin cuenta de Apple Developer (el plan lo marcaba
   como `[?]`). Se comprobará cuando haya motivo (antes de crear un job `ios-compile` o en M12) y costará un build iOS.
2. La cuota anotada (15 + 15) es la referencia para planificar builds hasta que se compruebe el periodo de renovación.

## Alternativas descartadas

| Opción                                | Por qué no                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Lanzar ahora el build iOS de simulador | Gasta uno de los 15 builds iOS para una comprobación que nadie puede ejecutar hasta M12.          |
| Dejar T0.12 abierta hasta hacerla     | Bloquearía el cierre de M0 por algo que no aporta antes de M12.                                   |

## Consecuencias

- ADR 0005 y el plan (§10.1) preveían un job `ios-compile` "semanal o al fusionar a `main`". Con 15 builds iOS no cabe
  compilar iOS en cada fusión (1 tarea = 1 PR). Ese job no existe aún; cuando se cree habrá que decidir si es semanal o
  manual.
- Un build nuevo de Android solo hace falta si cambia la huella nativa
  (`npx eas-cli fingerprint:compare --build-id <id> --environment development`). Los cambios solo de JavaScript se ven
  en el dev client ya instalado. El build `2a28cae3` ya está desfasado respecto a `main` (subida a Expo 58.1.0); el
  siguiente se lanzará en T0.13, que añade `expo-sqlite` (nativo).
- Lanzar cualquier build sigue exigiendo permiso expreso (`CLAUDE.md`).
- Si el riesgo de sorpresas de iOS (ADR 0005) pesa más adelante, este ADR se sustituye por uno nuevo.
