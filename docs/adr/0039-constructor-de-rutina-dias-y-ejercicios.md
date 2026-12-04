# 0039 · Constructor de rutina I: días y ejercicios con series, repeticiones, descanso, RPE y nota

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.12 (plan §13, M4: «Constructor de rutina I: días y ejercicios (series, reps, descanso, notas)»;
  aceptación: «Validación reps_min ≤ reps_max»). Sigue al constructor de dieta (ADR 0035–0038) y al catálogo de ejercicios (T4.5, ADR 0032).

## Contexto

Una rutina era un plan vacío: la pantalla del plan enseñaba «el constructor llegará pronto». La base de datos ya lo tiene todo
(migración 005): `routine_exercises` cuelga de un día (`plan_days`), solo de un plan de tipo rutina, con series 1–20, repeticiones
`reps_min` 1–100 y `reps_max` ≥ `reps_min`, descanso 0–3600 s, RPE objetivo 1–10 (`numeric(3, 1)`) y nota ≤ 500 caracteres. El
nombre del ejercicio es una COPIA que escribe el trigger `snapshot_routine_exercise`, y el `GRANT` de `insert`/`update` es por
columnas (ni `plan_id` ni `exercise_name`). Los días, su orden y su duplicado/borrado ya valen para cualquier plan (ADR 0038); la
RPC `duplicate_plan_day` ya copia los ejercicios.

## Decisión

1. **Sin migración.** Todo lo que la rutina necesita (tabla, triggers, políticas, límites, grants y la copia de ejercicios al
   duplicar un día) está en las migraciones 005 y 017, con sus pruebas pgTAP. Esta tarea solo añade app.
2. **Un día es de comidas o de ejercicios, nunca de las dos.** `PlanDay` gana `exercises` junto a `meals`; los triggers de la 005 ya
   impiden mezclar tipos, así que la lista del otro tipo sale vacía. `read` pide los dos embebidos en UNA consulta
   (`plan_days(…, diet_meals(…), routine_exercises(…))`) en vez de dos consultas según el tipo: el coste de un embebido vacío es
   despreciable y la lectura sigue siendo una sola ida y vuelta. Se comprobó contra el PostgREST local que la consulta anidada se
   resuelve (y que un embebido inventado da `PGRST200`, es decir, que la comprobación detecta fallos). `sortDays` ordena también los
   ejercicios por `position`.
3. **Los días de una rutina reutilizan la cabecera del día de la dieta** (`DayHeader`: nombre, «Opciones», edición del nombre), que se
   extrae de `PlanScreen` para que las dos pantallas no diverjan. Subir, bajar, duplicar y borrar un día usan las RPC y escrituras
   de ADR 0038 sin cambios. La confirmación de borrar dice qué se lleva: con ejercicios, «con sus N ejercicios» (singular y plural);
   un día solo tiene comidas o ejercicios, así que `DayActions` mira cuál de las dos listas no está vacía.
4. **Añadir un ejercicio es en dos pasos en su propia pantalla** (`add-exercise?day=`), como los alimentos (ADR 0036): elegir con el
   selector de la Biblioteca y poner series, repeticiones, descanso, RPE y nota. `plans` NO importa de `library` (la Biblioteca ya
   importa de `plans`: sería un ciclo), así que la ruta `professional/plan/[id]/add-exercise.tsx` une `ExercisePicker` con
   `AddExerciseScreen picker={ExercisePicker}`. La lista con buscador de ejercicios se extrae de `ExercisesScreen` a
   `ExerciseSearchList`, igual que `FoodSearchList`, y la comparten la Biblioteca y el selector. Un `Exercise` de la biblioteca ya
   cumple `PickedExercise` (misma forma), sin adaptador.
5. **Validación en el formulario con las mismas reglas que la base de datos** (`routine-form.ts`), con códigos de error que la
   pantalla traduce (`plans:builder.validation.<código>`):
   - series, repeticiones y descanso son ENTEROS escritos con dígitos: «3,5» es un error, no se redondea a 4; el RPE admite coma o
     punto (`parseDecimal`, un decimal, el mismo redondeo que `numeric(3, 1)`).
   - **`reps_min ≤ reps_max`** (`repsOrder`, en el campo del máximo) se comprueba con los dos campos a la vez; no se compara con
     un mínimo que ya es inválido (solo se avisa del mínimo).
   - **El máximo de repeticiones es opcional**: vacío = las mismas repeticiones que el mínimo (un ejercicio de «10 repeticiones»,
     no de «de 10 a 10»). Se guarda siempre `reps_max` explícito.
   - descanso y RPE son opcionales (vacío = `null`, «sin dato»; un descanso de 0 s es un valor); la nota se recorta y se cuenta en
     CARACTERES (no unidades UTF-16), como `char_length`.
   - La validación y el valor que se guarda salen de UNA función (`parseRoutineForm`): el esquema de Zod y `toRoutineDetails` no pueden
     discrepar. Punto de partida del alta: 3 series de 8 a 12, sin descanso ni RPE.
6. **Editar cambia series, repeticiones, descanso, RPE y nota, no el ejercicio.** Cambiar de ejercicio es quitar y añadir otro (el
   nombre es una copia del catálogo y el `update` de `exercise_id` también recalcularía la copia; mantener la edición sin el selector
   la deja simple y sin pantalla extra). Un ejercicio que se borró del catálogo (`exerciseId` `null`) conserva su nombre y se puede
   editar y quitar igual: lo que impide el trigger es otra cosa (ejercicio ajeno), no un ejercicio sin catálogo. Cada fila tiene su
   propio formulario de edición (con `testID` prefijado), de modo que pueden estar abiertos varios a la vez.
7. **Errores**: igual que en la dieta. Un aviso con el texto del código (nunca el mensaje del servidor) y «Reintentar» en los de red,
   que repite la misma acción con los mismos valores; al terminar toda escritura, también si falla, la pantalla vuelve a leer el plan.
   Un `update` que la RLS deja sin filas (plan archivado o ejercicio ya quitado) es `not_found`.
8. **Una rutina no tiene objetivo ni totales** (eso es de la dieta): la tarjeta de objetivos y los avisos solo salen en dietas.

## Alternativas descartadas

- **Dos consultas distintas según el tipo del plan** (leer primero el tipo): una ida y vuelta más para ahorrar un embebido vacío.
- **Un tipo de día distinto para rutina** (`RoutineDay` frente a `DietDay`): duplicaría `sortDays`, `DayActions`, `DayHeader` y todas
  las pruebas de días para algo que la base de datos ya garantiza (un día solo tiene lo de su plan).
- **Aceptar «8-12» en un solo campo**: más cómodo de escribir pero ambiguo con coma/punto y más difícil de validar y de leer con
  TalkBack; dos campos son más claros y el máximo es opcional.
- **Redondear series y repeticiones decimales**: una serie y media no existe; mejor avisar.
- **Permitir cambiar de ejercicio al editar**: ver la decisión 6; llegaría con un selector dentro de la edición si se pide.
- **Un selector con «Nuevo ejercicio» propio**: el alta de un ejercicio propio está en la Biblioteca (T4.5); el selector solo elige,
  como el de alimentos.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack) ni contra staging: la consulta anidada se ha comprobado contra el
  PostgREST local, y las pantallas con el cliente simulado. Sin E2E (Maestro no se ha podido ejecutar aquí).
- Reordenar y duplicar ejercicios dentro de un día se hicieron en T4.13 (ADR 0040); aquí los ejercicios se añaden siempre al final
  del día. Duplicar un DÍA ya copiaba sus ejercicios.
- No hay autoguardado: cada ejercicio se guarda al pulsar el botón. El control de concurrencia (`updated_at`) llegó en T4.14
  (ADR 0041): editar un ejercicio que otro cambió antes da `conflict` en vez de pisarlo.
- No hay agrupación en superseries, ni series con peso o tempo, ni descansos por serie: el modelo de datos (005) es una fila por
  ejercicio con series y repeticiones iguales.
- Editar un plan ACTIVO cambia lo que verá el cliente y no sube `plans.version` (llega con T4.17).
- El selector no filtra por grupo muscular ni material: solo busca por texto (RPC `search_exercises`, T4.5).
