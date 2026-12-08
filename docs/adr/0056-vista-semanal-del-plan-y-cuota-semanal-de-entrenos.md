# 0056 · Vista semanal del plan y cuota semanal de entrenos

- **Estado**: Aceptada. Sustituye una regla de la [ADR 0051](0051-adherencia-definicion-y-dominio.md): la de «una rutina sin días de la semana no planifica entrenos».
- **Fecha**: 2026-12-08
- **Tarea relacionada**: T5.9 (plan §13, M5: «Vista semanal del plan + adherencia propia»; dependencias T5.2 y T5.5; aceptación: «Adherencia coincide con el dominio»). Sin migración.

## Contexto

La pestaña «Plan» del cliente (plan §5.2: «Vista semanal, adherencia propia») era un marcador vacío (`ClientPlanScreen`). T5.11 (ADR 0051) dejó
hecha la cuenta de la adherencia como dominio puro; esta tarea la enseña. Al hacerlo apareció la pregunta que la 0051 dejó abierta:

- Una rutina cuyos días NO fijan día de la semana (el constructor del profesional hoy no los fija) son «sesiones que la persona elige»
  (ADR 0049: «una rutina de tres días se entrena tres veces por semana»). La 0051 las trataba así: **no planifican ningún entreno**. Con el
  constructor actual eso deja a casi todos los clientes con la adherencia calculada solo sobre comidas, y una pantalla que enseña «Entrenos»
  tendría que decir que no hay ninguno planificado aunque el profesional les haya montado tres sesiones por semana.
- La decisión ya estaba señalada como pendiente en la 0051 («una CUOTA SEMANAL … es un cambio de definición pendiente de decidir»). El
  usuario la ha tomado: **cuota semanal**.

## Decisión

1. **Cuota semanal para una rutina sin días de la semana** (`computeAdherence`, `weeklyQuotaPlanned`, `isActiveOn`). Si NINGÚN día de la rutina
   fija `weekdays`, la rutina planifica **tantos entrenos por semana como días tiene**, y en un periodo de `n` días que cuentan:
   - **planificados** = `round(cuota × n / 7)`: siete días son exactamente la cuota y un periodo corto se prorratea. «Cuentan» los días que
     existen y no son anteriores a la publicación ni a `starts_on` (`isActiveOn`: lo que `scheduledDayOn` exige antes de decidir QUÉ día toca,
     sin decidirlo). `cuota × n` dividido entre 7 es siempre un múltiplo de 1/7, así que **nunca cae en un .5**: el redondeo no depende de
     cómo se redondee (T8.1 puede usar `round` de Postgres y salir igual).
   - **hechos** = `min(días distintos con un entreno completado entre los que cuentan, planificados)`. Cuentan DÍAS, no entrenos: dos entrenos
     el mismo día valen uno (igual que en una rutina con días fijos, un día es un entreno) y entrenar más que la cuota no sube la cifra por
     encima de lo planificado. `in_progress` y `skipped` no cuentan.
   - Una rutina con algún `weekdays` sigue como en la 0051 (un entreno por día que toca, `scheduledDayOn`). Una rutina es de una manera o de
     la otra: no se mezclan (`hasFixedWeekdays` decide).
   - Para saber desde cuándo cuenta la cuota, la rutina del cliente lleva ahora `publishedOn` (`WorkoutPlan`, leído de `plans.published_at` con el
     día del dispositivo, como la dieta).
2. **Feature `week`** (`src/features/week`, ruta `client/(tabs)/plan`, que sustituye al marcador `ClientPlanScreen` y a su texto). Dominio puro
   `buildWeek` + hook `useWeek` + pantalla `WeekScreen`. Solo lectura: marcar comidas y entrenar se hace en «Hoy».
   - **La semana** es la de calendario (lunes a domingo) que contiene hoy.
   - **La adherencia** son los **últimos siete días que acaban AYER**, no hoy: las comidas de hoy que aún no han llegado a su hora (la cena)
     restarían puntos a quien va bien (la 0051 ya dejaba esa decisión a la pantalla). Lo que lleva hoy se ve en la fila de hoy. La tarjeta lo
     dice: «Últimos 7 días, hasta ayer».
   - **Nada se calcula aparte.** Cada fila de comidas pregunta a `computeAdherence` por sí sola (un periodo de UN día) y el entreno de un día fijo
     a `scheduledDayOn`; la tarjeta es `computeAdherence` sobre los siete días. Así la fila y el porcentaje no pueden contradecirse, que es la
     aceptación de la tarea; una prueba compara la tarjeta con una llamada directa al dominio.
   - **Cada día** dice su nombre (`Miércoles 9`, `formatLocalWeekday`), si es hoy, qué día de la dieta toca («Día fuerte: 1 de 2 comidas»; los
     días que aún no han llegado solo dicen cuántas tocarán) y su entreno: «hecho» (toque o no), «por hacer» o «sin hacer» si tocaba. Con una
     rutina por cuota ningún día «toca»: una línea arriba da la cuota de la semana («Entrenos de esta semana: 2 de 3»), prorrateada con los
     días de la semana que valen para la rutina y oculta si sale 0 (una sesión por semana publicada el sábado).
   - **El estado nunca va solo por color**: el nivel de adherencia (alta, media, baja) va en palabras, con un signo (`✓`, `–`, `✕`, oculto al
     lector de pantalla porque el texto ya lo dice) y el tono `success`/`warning`/`danger`. Se usan los tonos de texto de `feedback`, no los
     tokens `adherence.*`, que son para gráficos e iconos (ADR 0020). Sin nada planificado no hay porcentaje: «Aún no hay nada que puntuar».
3. **Datos: cuatro lecturas.** La dieta (`useTodayPlan`) y la rutina (`useActiveRoutine`) vigentes, ya en caché por «Hoy»; las marcas de comida
   del periodo (`mealCompletionsRepository.forPeriod` → `useMealMarks`, clave bajo la familia `meal-completions`, así que marcar una comida
   la invalida); y los días entrenados (`workoutSessionsRepository.completedDays` → `useCompletedWorkoutDays`, una fila por entreno terminado:
   un día con dos sale dos veces y el dominio lo cuenta una; `useFinishSession` la invalida). El rango es `[hoy − 7, hoy]`: los siete días
   de la adherencia y hoy. Sin tope ni paginación (ocho días son unas decenas de filas, muy lejos de las 1 000 de PostgREST). Se vuelve a leer
   todo al recuperar el foco la pestaña (`useRefreshTodayOnFocus`, `useRefreshRoutineOnFocus` y el nuevo `useRefreshCompletedDaysOnFocus`) y
   «hoy» se recalcula con él (`useLocalToday`). Mientras falte alguna lectura, cargando; un fallo sin datos es un error con su texto y
   «Reintentar» (también sin red, ADR 0023); un refresco que falla con la semana ya leída la deja y avisa con un aviso que deja reintentar.
4. **Piezas compartidas que salen de esta tarea.** `queryFailureCode` pasa de `today/ui` a `core/query` (tercer uso: «Hoy», sus comidas y la
   semana) con su prueba; `formatLocalWeekday` va junto a `formatLocalDay` en `core/utils/format-date`; el dominio de adherencia exporta
   `hasFixedWeekdays`, `weeklyQuotaPlanned` e `isActiveOn`. `week` no importa nada de otra feature salvo por su `index.ts` y su dominio solo
   usa tipos propios y el índice de `adherence` (los planes de `today` y `workouts` ya los cumplen por forma).
5. **Pruebas.** Dominio de la semana (33) y de la cuota (adherencia y calendario), repositorios y hooks de las dos lecturas nuevas, la
   publicación de la rutina, y la pantalla con la app real (`week.test.tsx`, 29 casos): las lecturas con su rango, la tarjeta, los siete días,
   las comidas y el entreno de cada uno con su signo y su tono, la cuota (dos entrenos el mismo día, tope, prorrateo), sin plan, nada que
   puntuar, cargando y fallando (cada una de las cuatro lecturas), «Reintentar», sin red, refresco fallido con aviso y relectura al
   recuperar el foco.

## Consecuencias y límites

- **T8.1 debe copiar la cuota en SQL**: `round(n_días_rutina × días_que_cuentan / 7)` planificados y `least(días_distintos_entrenados,
  planificados)` hechos, solo si ningún día de la rutina fija `weekdays`. Las pruebas del dominio son su contrato.
- **La cuota es «los días de la rutina»**: una rutina de seis sesiones planifica seis por semana. Hasta que el profesional pueda fijar cuántas
  veces por semana (o los días), no hay otra fuente. Sigue siendo una definición PROVISIONAL [S] como el resto de la 0051.
- **Una rutina publicada a mitad de semana** se prorratea y puede dar 0 entrenos (sin cuota que enseñar) aunque la persona entrene: esos
  entrenos se ven en su día, no cuentan contra nada.
- **Cambiar de plan a mitad de periodo** mezcla las dos estructuras, como ya dice la 0051 (no hay historial de versiones en el cliente).
- **Solo lectura**: no se marca nada desde «Plan».
- **Al cambiar de día** (la app abierta de un día para otro) el rango que se lee cambia con «hoy» y las dos lecturas del periodo empiezan de
  cero: la pantalla dice «Cargando tu semana…» o, sin red, «sin conexión» con «Reintentar», aunque la semana de ayer siga en la caché. No se
  conserva lo anterior (`placeholderData`) porque sería una semana calculada contra el «hoy» equivocado; la caché en disco de T6.7 lo
  resuelve de raíz.
- **Sin pgTAP nuevo**: no hay migración ni SQL nuevo. Las dos lecturas nuevas son consultas estándar bajo la RLS que ya cubren la 006 y
  la matriz 081; el rango, el orden y la exclusión de los entrenos en curso se comprueban contra un doble, **no contra una base real**
  (Docker no estaba en marcha para ejecutar nada). Tampoco contra el PostgREST de staging.
- **No probado en un móvil**: las siete tarjetas con fuente grande, el lector de pantalla (los signos van ocultos, el texto lo dice todo) y
  el cambio de día con la app en segundo plano toda la noche.
