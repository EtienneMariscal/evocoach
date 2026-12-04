# 0040 · Constructor de rutina II: subir, bajar y duplicar ejercicios por RPC atómica

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.13 (plan §13, M4: «Constructor de rutina II: reordenar y duplicar»; aceptación: «Orden persistido»).
  Sigue al constructor de rutina (ADR 0039) y repite para los ejercicios lo que el ADR 0038 hizo con días y comidas.

## Contexto

Los ejercicios de un día de rutina se añadían siempre al final y no se podían mover: uno mal colocado se quitaba y se volvía a
añadir con todos sus detalles. La tabla `routine_exercises` (migración 005) no tiene restricción única sobre la posición, pero el
`GRANT` de `update` sí permite escribir `position` fila a fila: reordenar con varios `update` sueltos sería un conjunto de
transacciones distintas (si se corta la conexión a la mitad queda un orden a medias, y dos dispositivos pueden pisarse).

## Decisión

1. **Migración 018** con dos RPC, con el mismo patrón y los mismos errores estables que la 017 (ADR 0012, ADR 0038): `public.<nombre>`
   `SECURITY INVOKER` con `EXECUTE` solo para `authenticated`, y la lógica en `private.<nombre>` `SECURITY DEFINER` con
   `search_path` vacío, que reutiliza `private.lock_editable_plan` (rol, propiedad, vínculo, plan no archivado) y bloquea el plan y
   después el día.
   - `reorder_routine_exercises(day, ids)`: recibe la lista COMPLETA de ids de los ejercicios del día en el orden nuevo y deja las
     posiciones en 0…n-1, sin huecos. Si la lista no es exactamente la de ahora (falta uno, sobra uno, hay uno repetido, nulo o de
     otro día) responde `conflict` y no cambia nada: otro dispositivo cambió el día y la app vuelve a leer.
   - `duplicate_routine_exercise(id)`: copia el ejercicio con sus series, repeticiones, descanso, RPE y nota JUSTO DESPUÉS del
     original, desplazando una posición lo que venía detrás. Devuelve el id de la copia.
2. **El nombre de la copia lo decide el trigger de snapshot.** `snapshot_routine_exercise` vuelve a copiar el nombre del catálogo al
   insertar (y no hay forma de saltarlo desde la RPC): si el ejercicio se renombró en la Biblioteca desde que se añadió, la copia lleva
   el nombre de ahora y el original conserva el suyo. Un ejercicio sin ejercicio de catálogo (`exercise_id` nulo, porque se borró)
   conserva su nombre en la copia. Está probado en pgTAP para que no cambie sin querer.
3. **Mover un ejercicio de un día a otro no se ofrece**: se quita y se añade, o se duplica el día entero.
4. **App**: repositorio (`reorderExercises`, `duplicateExercise`) y hooks (`useReorderExercises`, `useDuplicateExercise`) como los de
   comidas; `moveId` (dominio, ya existía) calcula la lista nueva. Cada ejercicio gana un botón «Opciones» (el mismo
   `OptionsToggle` que días y comidas) que abre `ExerciseOrderActions`: «Subir» y «Bajar» (desactivados en los extremos y mientras
   se escribe) y «Duplicar» (con progreso). Duplicar cierra las opciones; mover las deja abiertas. «Editar» esconde las opciones
   mientras dura el formulario. Un plan archivado no ofrece opciones. Los textos son los de las acciones de días y comidas
   (`plans:builder.actions.*`): no hay claves nuevas.
5. **Errores**: `conflict` avisa sin «Reintentar» (repetir la misma lista vieja no arregla nada: la pantalla vuelve a leer sola);
   los fallos de red avisan con «Reintentar», que repite el mismo movimiento o la misma copia.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack) ni hay anuncio de TalkBack tras mover. Sin E2E (Maestro no se ha podido
  ejecutar aquí). Las RPC se probaron en pgTAP contra la base local y se aplicaron a staging con el permiso vigente (`--dry-run`
  antes); la app no se ha ejecutado contra el PostgREST de staging.
- Reordenar se protege con `conflict`; duplicar un ejercicio que otro dispositivo acaba de quitar sale como `not_found`. Editar sigue
  siendo «gana el último» hasta el control de concurrencia (`updated_at`) de T4.14.
- No hay arrastrar y soltar: subir y bajar de uno en uno (decisión de accesibilidad y de coste, igual que en ADR 0038).
- Editar o reordenar en un plan ACTIVO cambia lo que verá el cliente y no sube `plans.version` (llega con T4.17).
