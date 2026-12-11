# 0054 · Terminar el entreno: hora de fin acotada, resumen de solo lectura y «la última vez» de cada ejercicio

- **Estado**: Aceptada
- **Fecha**: 2026-12-08
- **Tarea relacionada**: T5.5 (plan §13, M5: «Finalizar entreno + resumen + "última vez"»; aceptación: «Resumen correcto»). Sin migración.

## Contexto

T5.4 (ADR 0052) deja el entreno `in_progress` y registra las series una a una. De `workout_logs` (migración 008) importa aquí:

- `workout_logs_status_times`: en curso = empezado y sin fin; completado = empezado Y con fin; omitido = ni lo uno ni lo otro.
- `workout_logs_duration`: `finished_at >= started_at` y `finished_at - started_at <= 24 h`.
- El trigger `prepare_workout_log` rechaza (`23514`) una hora de inicio o de fin a más de un día en el futuro, hace inmutables `id`,
  `client_id`, `plan_id`, `plan_day_id` y `local_date` (`42501`) y acota `client_updated_at` a «ahora».
- La política de edición exige el cliente propio y, en el `with check`, una rutina ACTIVA: con la rutina archivada un `UPDATE` da
  `42501` («row-level security»). La de borrado solo exige ser el cliente propio; las series se borran en cascada.
- El profesional vinculado lee el entreno pero no lo edita ni lo borra.

## Decisión

1. **Terminar es un `UPDATE` idempotente**, no un upsert: `workoutSessionsRepository.finish` escribe SOLO `status = 'completed'`,
   `finished_at` y `client_updated_at`, con `.eq('id').eq('client_id').select('id')` (el `client_id` explícito: la RLS también deja
   leer al profesional). **No filtra por estado**: repetir la escritura (un reintento tras perder la respuesta) toca la misma fila. Sin
   filas devueltas (borrado desde otro dispositivo) lanza `not_found`; con la rutina archivada la RLS lo rechaza y la app lo traduce a
   `forbidden`.
2. **La hora de fin es «ahora» acotada a `[inicio, inicio + 24 h]`** (`finishTime`, dominio). Un reloj atrasado no hace terminar antes de
   empezar y un entreno que se dejó abierto días se cierra con la duración máxima en vez de rebotar con un error que la persona no
   puede arreglar. Sin hora de inicio válida se usa «ahora». `client_updated_at` es el instante real del dispositivo. Como la
   escritura es idempotente, **cada intento toma su propia hora** (a diferencia de empezar, donde el reintento repite el intento
   entero para no crear dos entrenos): un reintento tardío no recorta la duración con la hora de un fallo antiguo; si la primera
   escritura sí llegó, el reintento solo mueve la hora de fin unos segundos.
3. **Hay que haber registrado al menos una serie** (`canFinish`): un entreno vacío no tiene nada que contar, así que el botón queda
   desactivado con un texto que lo dice y lo que se ofrece es descartarlo. `FinishWorkout` pide confirmación (`Alert`: después ya no se
   cambian las series, y las escritas sin guardar no se incluyen) y **espera a que no haya escrituras de series en curso** (`useIsSavingSets`, que cuenta las mutaciones de
   `save-set` de la cuenta): terminar a mitad dejaría esa serie fuera del resumen. Mientras termina, los dos botones esperan. Un fallo
   enseña el aviso con el texto de su código y «Reintentar» (sin volver a preguntar).
4. **Caché y relectura** (`useFinishSession`). Al guardar bien, el entreno pasa a `completed` con su `finishedAt` en la caché: la pantalla
   enseña el resumen sin esperar. SIEMPRE, también si falla (la primera escritura pudo llegar aunque se perdiera la respuesta), se
   vuelven a leer el entreno, los entrenos en curso de la cuenta (ya no hay uno que «Continuar») y los recientes (este ya cuenta para la
   «última vez» de la próxima vez). La mutación no termina hasta releer, así que el botón sigue ocupado hasta entonces.
5. **Descartar** (`useDiscardSession`): `DELETE ... where id = ? and status = 'in_progress'` (las series se van en cascada). Solo borra un
   entreno EN CURSO: uno terminado no se descarta desde la app. Idempotente (cero filas no es un error). Confirmación con botón
   `destructive`; al terminar vuelve a «Hoy» (`router.dismissTo('/client')`, solo si la pantalla sigue montada). Relee los entrenos en
   curso pero NO el propio entreno: ya no existe y la pantalla enseñaría un instante «no encontramos este entreno». Funciona con la
   rutina archivada (el borrado no depende del plan).
6. **Resumen de solo lectura** (`summarizeWorkout`, dominio, y `WorkoutSummaryView`). La pantalla de la sesión se ramifica por el estado:
   `status !== 'in_progress'` enseña el resumen en lugar de las filas de series (también abre así un entreno ya terminado). Cuenta solo
   lo REGISTRADO, y solo de los ejercicios que el día de la rutina tiene todavía (una serie de un ejercicio que el profesional ya quitó
   no suma a unos totales que no se podrían ver desglosados): duración, series, repeticiones, volumen, «ejercicios X de Y» y, por
   ejercicio en el orden de la rutina, sus series con carga, repeticiones y RPE. El **volumen** (carga × repeticiones) se suma en
   **centésimas enteras** (`22,5 × 8 + 22,4 × 8` da 359,2 y no 359,20000000000005); es `null` —y no se enseña— si ninguna serie llevó
   carga (todo con el peso corporal); un `0` escrito sí es carga (volumen 0). La duración sale de las dos horas (`durationSeconds`,
   `durationParts`: «45 minutos», «1 h 30 min», «Menos de 1 minuto») y no se enseña si falta alguna. Cada cifra es un elemento
   accesible con su etiqueta («Series: 12»). «Volver a Hoy» deja la pila del entreno.
7. **«La última vez»** (`recentCompleted`, `lastTimeFor`). Una consulta (`useRecentWorkouts(planDayId)`) trae los
   `RECENT_WORKOUTS_LIMIT = 5` últimos entrenos TERMINADOS de ese día de la rutina, por `local_date` y `finished_at` de más a menos
   reciente, con sus series embebidas. De ahí cada ejercicio toma el entreno más reciente en que se hizo ÉL (un entreno en que se
   saltó ese ejercicio no cuenta) y la tarjeta enseña «Última vez (fecha): 60 kg × 8 · 60 kg × 7» (sin carga, «12 repeticiones»). **No
   rellena los campos**: es información, no una sugerencia de progresión. Es un dato de apoyo: mientras carga, o si falla (sin red), no
   se enseña y no se avisa. Se invalida al terminar un entreno.
8. **Fecha de día**: `formatLocalDay(localDate)` pasa a `core/utils/format-date` (lo necesitan `workouts` y `tracking`, y una feature no
   importa de otra); `tracking/ui/format-day.ts` delega en ella.
9. **pgTAP** (`029_workout_finish.test.sql`, 43 comprobaciones): los `UPDATE`/`DELETE` de la app como SQL bajo RLS: terminar y repetirlo,
   la hora de fin (la duración máxima de 24 h se acepta; más, antes del inicio o más de un día en el futuro, `23514` con el motivo
   exacto), que terminar no toca las series, quién no puede (otro cliente no ve la fila; el profesional vinculado la ve y no la edita
   ni la borra), la consulta de «la última vez» (orden por día y hora de fin; sin los entrenos en curso ni los de otro día de la
   rutina; con sus series), descartar (solo en curso, cascada, idempotente, uno terminado se conserva) y la rutina archivada (no se
   termina, `42501`; sí se descarta).

## Consecuencias y límites

- **Un entreno que se dejó sin terminar** (otro día, o el mismo si no se vuelve a abrir) sigue `in_progress`: «Continuar entreno» solo
  mira hoy y la adherencia (T5.11) solo cuenta los terminados, así que no se ofrece ni cuenta. No hay limpieza en M5; si hiciera falta
  cerrarlos o descartarlos solos, es del cálculo de adherencia en SQL (T8.1).
- **No se reabre ni se editan las series de un entreno terminado**: el resumen es de solo lectura. Corregir un error obliga a
  descartar (solo si sigue en curso) o a aceptarlo.
- La «última vez» solo mira los últimos cinco entrenos del día: un ejercicio que no se hizo en ellos no enseña nada. No compara cargas
  ni sugiere progresión.
- La «última vez» se busca por el día de la rutina (`plan_day_id`): con una rutina nueva (otra plantilla asignada, días con otros ids)
  empieza de cero aunque el ejercicio sea el mismo. Publicar cambios de la misma rutina no la reinicia mientras sus días conserven el id (si se borran y se rehacen, sí).
- **Lo escrito en una fila y no guardado no entra en el resumen**: cada fila guarda su serie por su cuenta y el resto de la pantalla no
  sabe qué hay sin guardar. La confirmación de terminar lo avisa; no se bloquea ni se guarda solo.
- Un reloj del dispositivo adelantado más de 24 h hace que la base rechace la hora de fin (`validation`): el aviso lo dice y no se
  puede arreglar desde la app.
- Un día de la rutina que el profesional borró mientras tanto deja el entreno sin su resumen (el aviso «el día de este entreno ya no
  está en tu rutina»); las series quedan en la base.
- Sin conexión no se puede terminar ni descartar (falla con el aviso de red): la escritura por la outbox llega con T6.6.
- **No probado en un móvil** (la hoja de confirmación nativa, TalkBack con las cifras del resumen y con los botones desactivados, fuente
  grande en la fila de cifras) ni contra el PostgREST de staging: las consultas son estándar de la librería y su SQL equivalente está en
  pgTAP.

## Actualización (T6.6c)

Terminar y descartar el entreno pasan por la outbox (ADR 0002, «Actualización (T6.6c)»): `finish` encola el estado COMPLETO del entreno
(`upsert_workout_log` con `status: 'completed'`, su día de la rutina, fecha, inicio y la hora de fin acotada) y deja de ser un `UPDATE`
(no hay `not_found`: si el entreno se hubiera borrado desde otro dispositivo, se vuelve a crear). `discard` encola un borrado
(`workout/delete`) que el cliente real envía como `DELETE` directo con `status = 'in_progress'`, detrás de lo que el entreno tenga
pendiente. Terminar pasa el entreno a `completed` en la caché y deja «el entreno en curso» de ese día en `null` sin esperar al servidor;
los recientes, el historial y los días entrenados NO se releen al terminar (lo hace `SyncHost` al vaciarse la cola). Lo demás sigue igual.
