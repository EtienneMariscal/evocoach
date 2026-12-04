# 0038 · Estructura de la dieta: reordenar y duplicar por RPC atómica, renombrar y borrar con confirmación

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.11 (plan §13, M4: «Reordenar/duplicar/borrar comida o día»; aceptación: «Orden persistido»). Sigue a
  los días y comidas (ADR 0035), los alimentos (ADR 0036) y los objetivos (ADR 0037).

## Contexto

El constructor solo sabía AÑADIR días y comidas (ADR 0035): un día mal nombrado, una comida en mal sitio o un alimento colocado en
la comida equivocada no se podían corregir sin borrar el plan entero. Dos hechos del modelo (migraciones 005 y 006) condicionan
cómo se hace:

- `plan_days` tiene `unique (plan_id, position) deferrable initially deferred`. La restricción se aplaza al final de la transacción,
  pero cada `update` suelto de PostgREST es SU transacción: intercambiar la posición de dos días choca a mitad.
- Los macros de un alimento de una comida (`kcal`, `protein_g`…, `food_name`) son una COPIA que escribe el trigger `snapshot_diet_item`
  al insertar; esas columnas no están en el `GRANT` de `insert`, así que la API no puede copiar un alimento tal como estaba.
  Solo el código `SECURITY DEFINER` del mismo dueño puede, con `app.copying_plan = 'on'` (el patrón de `duplicate_plan`, 006).

## Decisión

1. **Migración 017 con cuatro RPC** (`reorder_plan_days`, `reorder_diet_meals`, `duplicate_plan_day`, `duplicate_diet_meal`) en el
   patrón de ADR 0012: `public.<nombre>` con `SECURITY INVOKER`, una sola sentencia y `EXECUTE` solo para `authenticated`; la lógica
   en `private.<nombre>` (`SECURITY DEFINER`, `search_path` vacío). Como la RLS no se aplica dentro, la función comprueba ella misma
   el rol, la propiedad del plan y el vínculo activo (`private.lock_editable_plan`) y bloquea en el orden de la 006: vínculo
   (`for share`), plan (`for update`) y, al tocar comidas, el día (`for update`). Errores estables, el mensaje es el código:
   `forbidden`, `not_linked`, `plan_archived`, `conflict`, `not_found`; `mapSupabaseError` ya los reconoce (ADR 0018).
2. **Reordenar manda la lista COMPLETA de ids en el orden nuevo.** La función exige que sea EXACTAMENTE el conjunto actual (mismo
   número, sin repetidos, todos del plan o del día); si no, `conflict` y no cambia nada. Así una pantalla con la lista vieja (otro
   dispositivo añadió, borró o duplicó algo) no pisa en silencio: avisa y vuelve a leer. Las posiciones quedan en `0…n-1`, sin huecos.
   Las comidas se reordenan igual aunque no tengan restricción única: una sola operación, sin estados intermedios.
3. **Duplicar copia en profundidad justo DESPUÉS del original**, desplazando una posición lo que venía detrás. El nombre y los macros
   de cada alimento se conservan tal como estaban (también si el alimento del catálogo cambió o se borró después, y la ración solo si
   sigue siendo válida): una copia que recalculara con el catálogo de hoy no sería una copia. El día duplicado copia también sus
   `routine_exercises`, para que la misma función sirva a rutinas cuando llegue su constructor (T4.13).
4. **Mover es «subir / bajar una posición» con botones**, no arrastrar. `moveId(ids, id, direction)` (dominio puro) devuelve la lista
   nueva o `null` en los extremos; los botones de los extremos están DESACTIVADOS (el estado se lee con el lector de pantalla, no
   solo se ve). Un arrastre en una lista con tantos controles es difícil con TalkBack y con fuente grande; los botones cumplen los
   48 dp y la prueba es directa.
5. **Borrar y renombrar son escrituras simples bajo RLS**, sin RPC: `delete` por id (lo de dentro cae en cascada) y `update` de
   `name` / `meal_type` / `label`. Un `update` que la RLS deja sin filas (plan archivado o ya borrado) no da error: se convierte en
   `not_found`, como en ADR 0036 y 0037. **Borrar pide confirmación** (`Alert.alert`, prometida en ADR 0036) y dice qué se lleva:
   «Se borrará «Lunes» con sus 2 comidas y los alimentos que tengan. No se puede deshacer.», con singular y con la variante sin
   contenido.
6. **Las acciones viven detrás de un botón «Opciones»** en cada día y cada comida (que pasa a «Cerrar»), no como cinco botones fijos por
   fila: con 5 comidas por día la pantalla sería un muro de botones. Abierto, enseña Subir, Bajar, Duplicar, Editar y Borrar, con el
   nombre de lo que tocan en la etiqueta accesible («Subir Lunes»). «Editar» sustituye las opciones por el formulario de nombre (día) o
   de tipo y nombre (comida), con los MISMOS campos y validación que el alta (`DayNameField`, `MealFields`; los `testID` de la
   edición llevan prefijo para no chocar con los del alta, que puede estar abierta a la vez). Mientras una escritura de ese día o
   comida está en curso ningún botón se puede volver a pulsar; duplicar y borrar muestran su progreso.
7. **«Día N» cuenta por el LUGAR en la lista, no por `position`.** Tras borrar un día quedan huecos en las posiciones (0, 1, 3) y
   «Día 4» detrás de «Día 2» sería absurdo. El repositorio ya devuelve los días ordenados (`sortDays`), así que el lugar es estable.
8. **Errores**: un aviso con el texto del código (nunca el mensaje del servidor); los de red llevan «Reintentar», que repite la misma
   acción. Un `conflict` no ofrece reintento (repetir la misma lista vieja no lo arregla): al terminar toda escritura, también si
   falla, la pantalla vuelve a leer el plan (`onSettled`) y enseña lo que hay.

## Alternativas descartadas

- **Intercambiar posiciones con `update` sueltos**: choca con `unique (plan_id, position)` a mitad y deja el orden a medias si se
  corta la conexión.
- **Reordenar mandando solo «mover X a la posición N»**: no detecta que la pantalla estaba desactualizada; con la lista completa el
  servidor puede decir `conflict`.
- **Copiar desde la app** (leer el día y reinsertarlo): no puede escribir los macros copiados y recalcularía con el catálogo de hoy.
- **Arrastrar y soltar**: ver la decisión 4. Podría añadirse después como atajo sin quitar los botones.
- **Borrado lógico** (`deleted_at`): llegará con el RGPD (T9.4); aquí un día o una comida borrados no se recuperan, y por eso se avisa.
- **Subir `plans.version` al editar un plan activo**: pertenece a la publicación (T4.17).

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack) ni contra un PostgREST real: las RPC se han probado con pgTAP contra la
  base local (107 casos: permisos, `anon`, otros profesionales, cada forma de lista inválida, atomicidad, plan archivado, vínculo
  pendiente, copia independiente de cambios del catálogo) y la pantalla con el cliente simulado.
- TalkBack no anuncia la nueva posición tras mover: el elemento cambia de sitio y hay que explorar para encontrarlo.
- No se reordenan los alimentos dentro de una comida (se añaden al final y se quitan); no hay arrastrar.
- Editar o borrar en un plan ACTIVO cambia lo que ve el cliente y no sube la versión: hasta T4.17 el cliente no lee planes.
- El control de concurrencia general (`updated_at`, «dos pestañas no se pisan») se hizo en T4.14 (ADR 0041): renombrar un día y editar
  una comida ya no pisan un cambio ajeno (`conflict`); la reordenación ya se protegía así.
- Reordenar y duplicar los ejercicios de una rutina, y su interfaz, son T4.13 (la RPC de duplicar un día ya los copia).
- La migración 017 está aplicada en la base local y se aplica a staging con el permiso vigente, tras `--dry-run`.
