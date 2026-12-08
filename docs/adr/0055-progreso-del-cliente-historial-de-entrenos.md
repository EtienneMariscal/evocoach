# 0055 · Progreso del cliente: una sección «Entrenos» con el historial de entrenos terminados

- **Estado**: Aceptada
- **Fecha**: 2026-12-08
- **Tarea relacionada**: T5.8 (plan §13, M5: «Pantalla Progreso (pestañas)»; aceptación: «Navegación fluida»). Sin migración.

## Contexto

La pestaña «Progreso» del cliente (plan §5.2: «Peso, medidas, entrenos, fotos») tenía dos secciones, Peso y Medidas, con un selector de
botones arriba (ADR 0050 y 0053; este último dejó escrito que T5.8 «lo amplía (fotos, entrenos) o lo sustituye por pestañas de verdad»).
Los entrenos terminados (T5.5, ADR 0054) solo se veían justo al terminarlos: no había dónde repasar los de otros días. Las fotos son
T7.x (M7, después de T5.8), así que esta tarea añade lo que sí existe: el historial de entrenos.

Lo que condiciona el diseño de `workout_logs` (migración 008):

- **`plan_day_id` no tiene clave foránea** (la cabecera de la migración lo dice: el día del plan del cliente se comprueba por trigger). PostgREST
  no puede embeber `plan_days(name)`: el nombre del día no sale de la consulta del historial.
- El resumen de un entreno (T5.5) se pinta con los ejercicios del día de **la rutina vigente** (`useActiveRoutine` + `findWorkoutDay`): si el
  día ya no está en ella (el profesional publicó otra rutina, o lo borró) la pantalla dice «el día de este entreno ya no está en tu rutina».
- La RLS de `workout_logs` deja leer el cliente propio y al profesional vinculado; no hay un índice por estado (`workout_logs_client_date_idx`
  es `(client_id, local_date desc)`).

## Decisión

1. **Tres secciones en el mismo selector: Peso | Medidas | Entrenos.** Se mantiene el patrón de botones de los ADR 0050 y 0053 (el
   seleccionado va relleno Y dice «seleccionado» en su nombre accesible; solo se monta la sección que se ve) y se le añade `flexWrap`: con
   la fuente grande tres botones no caben en una fila y pasan a la siguiente en vez de salirse de la pantalla. No se crean «pestañas de
   verdad» (un primitivo nuevo con rol `tab`): el selector es el mismo de la ficha del cliente y de los tipos de medida, y cambiarlo es
   decisión del sistema de diseño, no de esta tarea. La sección elegida se conserva al abrir un entreno y volver, y al cambiar de pestaña
   de la app (la pestaña sigue montada).
2. **`workoutSessionsRepository.history(clientId)`** lee los últimos `WORKOUT_HISTORY_LIMIT = 100` entrenos TERMINADOS (`status =
   'completed'`), por `local_date` y `finished_at` de más a menos reciente, en UNA consulta con las series embebidas **solo como ids**
   (`workout_set_logs(id)`): de ahí sale `setCount` sin traer carga, repeticiones ni RPE de cada serie. No usa los agregados de PostgREST
   (`workout_set_logs(count)`): vienen desactivados por defecto. Pide el cliente de forma explícita (`.eq('client_id', …)`): la RLS también
   deja leer al profesional vinculado, y **la ficha del cliente (T5.10) reutiliza esta misma consulta** con el id del cliente. Sin paginar,
   como el peso (ADR 0050): a unos cuatro entrenos por semana son ~6 meses; al llegar al tope la pantalla lo dice («Se enseñan los 100
   entrenos más recientes.») en vez de cortar sin avisar.
3. **Dominio** (`domain/history.ts`, TS puro): `WorkoutHistoryEntry` (`id`, `planDayId`, `localDate`, `startedAt`, `finishedAt`, `setCount`),
   `sortWorkoutHistory` (la lista no depende del orden en que la devuelva la base: por día y, con el mismo día, por la hora de fin como
   INSTANTE —`Date.parse`, no el texto: `12:00+05:00` es antes que `09:00Z`—; una hora ilegible cuenta como la más antigua y dos ilegibles
   empatan) y `mayHaveOlderWorkouts`. La duración sale de `durationSeconds` (T5.5) y se escribe con `useDurationText`, extraído de
   `WorkoutSummaryView` para que el resumen y la fila no repitan los tres formatos («45 minutos», «1 h 30 min», «Menos de 1 minuto»).
4. **Hooks**: `useWorkoutHistory` (clave `['workouts', cuenta, 'history']`) y `useRefreshWorkoutHistoryOnFocus` (relee al recuperar el foco,
   `cancelRefetch: false`, igual que el peso). `useFinishSession` invalida también el historial: un entreno recién terminado ya figura en él.
   `useDiscardSession` NO lo toca (solo se descarta un entreno EN CURSO, que nunca estuvo en la lista).
5. **Pantalla** (`WorkoutHistoryPanel`, exportada por el índice de `workouts` y montada por `ProgressScreen` de `tracking`: `workouts` no
   importa de `tracking`, así que no hay ciclo). Una `FlashList` con el patrón del peso: cargando o fallo con «Reintentar» mientras no hay
   historial leído (también sin red, nunca «cargando» sin red: ADR 0023), la lista obsoleta más un aviso si un refresco falla, y «tirar para
   refrescar». Cada fila (`ListItem`) dice el día de la rutina, `8 de diciembre de 2026 · 45 minutos · 12 series` (sin la duración si no se
   puede calcular: no se inventa) y abre `/client/workout/session/<id>`, que ya enseña el resumen de un entreno terminado.
6. **Qué pasa con un día que la rutina vigente ya no tiene.** El nombre del día solo se conoce por la rutina vigente (decisión 2: no hay
   clave foránea que embeber), y el resumen solo se puede pintar con ella. Así que la fila lo trata según lo que se sepa de la rutina
   (`useActiveRoutine`, que «Hoy» ya tiene en caché):
   - **El día está en la rutina**: lleva su nombre (o «Día N», por su lugar) y se abre.
   - **No está, o no hay rutina**: la fila dice «Día que ya no está en tu rutina», conserva fecha, duración y series, y **no se abre** (no
     habría con qué pintar el resumen). No es un botón: el lector de pantalla no la anuncia como pulsable.
   - **Aún no se sabe** (la rutina carga o falló): se llama «Entreno» y se deja abrir; la pantalla del entreno enseña entonces su propio
     estado. Una rutina que falla no puede dejar inutilizable el historial.
7. **Pruebas.** Dominio, repositorio (la consulta exacta, el tope, el orden, la traducción y los fallos), hooks, y la pantalla con la app
   real (`renderApp`): el selector, el orden con una base desordenada, el texto de cada fila, singular y plural, el tope, vacío, cargando,
   fallo con «Reintentar», sin red, el refresco fallido con la lista ya leída (aviso con «Reintentar»), la relectura al recuperar el foco,
   abrir un entreno y volver a la misma sección, y los tres casos de la decisión 6.

## Consecuencias y límites

- **Sin pgTAP nuevo**: no hay migración ni SQL nuevo. La consulta es una lectura estándar de `workout_logs` bajo la RLS que ya cubren la 008
  y la matriz 081; el orden y la exclusión de los entrenos en curso se comprueban en las pruebas de la app contra un doble, **no contra una
  base real**. La ficha del profesional (T5.10) es el sitio natural para un pgTAP de lo que ve el profesional vinculado.
- **Los entrenos de una rutina anterior no se pueden abrir** (decisión 6): se ven en la lista pero sin su desglose. Abrirlos exigiría que el
  resumen se pintara con las series y los nombres que guardó el propio entreno (`workout_set_logs.exercise_name`), no con la rutina vigente: es un
  cambio del resumen de T5.5, no de esta lista. Si T5.10 lo necesita para el profesional, es el momento.
- **«Volver a Hoy»** del resumen sigue llevando a «Hoy» aunque se haya abierto desde el historial; la flecha de la cabecera vuelve a
  «Progreso». No se ha distinguido de dónde se llega.
- **Sin gráficas ni agrupación por mes ni cifras por fila** (volumen, repeticiones): la fila es el índice, el detalle es el resumen. Sin
  buscador ni filtros.
- **No hay pestañas de verdad** (rol `tab`, «1 de 3» para el lector de pantalla): son botones con «seleccionado» en el nombre, como el resto
  de la app. Las fotos (T7.x) serán una cuarta sección del mismo selector.
- Sin conexión no se puede leer lo que no esté ya en la caché de la sesión (la caché en disco llega con T6.7).
- **No probado en un móvil** (tres botones del selector con fuente grande, las filas con TalkBack, la lista con 100 entrenos) ni contra el
  PostgREST de staging: la consulta embebida usa la misma relación que `read` y `recentCompleted`.
