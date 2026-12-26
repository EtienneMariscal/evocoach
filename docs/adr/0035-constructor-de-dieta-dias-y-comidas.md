# 0035 · Constructor de dieta I: días y comidas con altas al final, una sola lectura y sin migración

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.8 (plan §13, M4: «Constructor de dieta I: días y comidas»; aceptación: «Estructura guardada»). Sigue a la
  lista de planes (ADR 0034) y prepara los alimentos y totales (T4.9), los objetivos (T4.10) y reordenar/duplicar/borrar (T4.11).

## Contexto

La migración 005 ya tiene `plan_days` y `diet_meals` con su RLS: se escriben solo en planes editables (los del profesional, no
archivados, de plantilla o de cliente con vínculo activo), y un trigger deduce `plan_id` del día y exige que sea una dieta. Falta la
pantalla que las llena.

## Decisión

1. **Sin migración.** Las columnas insertables (`plan_days`: `plan_id, position, name, weekdays`; `diet_meals`: `plan_day_id,
   position, meal_type, label, time_hint, notes`) y la RLS bastan. Los tipos generados exigen `plan_id` en el alta de una comida
   aunque lo ponga el trigger y no esté en el `GRANT`: el repositorio lo salva con un `@ts-expect-error` motivado, en un solo sitio.
2. **Ruta `professional/plan/[id]`** (fuera de las pestañas) y las filas de la lista de planes pasan a ser pulsables. Un plan que no
   existe o es de otro profesional sale como «no existe o no es tuyo» (la RLS no distingue los casos).
3. **Una lectura** (`structureRepository.read`): el plan con `plan_days(…, diet_meals(…))` embebido en una consulta, validada con Zod y
   ordenada en el dominio (`sortDays`: la base no garantiza el orden de lo embebido). Clave `['plans', cuenta, 'detail', planId]`,
   dentro de la familia que invalida `plansKey`.
4. **Altas al final y leyendo la posición justo antes**: `addDay`/`addMeal` piden la mayor `position` y insertan la siguiente, en vez
   de fiarse de la caché (que puede estar vieja si se abrió el plan en dos dispositivos). Quedan dos viajes y una carrera
   teórica entre ellos: la restricción `(plan_id, position)` única la convierte en un error recuperable (el aviso lleva «Reintentar»,
   que vuelve a leer la posición).
5. **Formularios pequeños, en la propia pantalla.** Día: nombre opcional (1–80 caracteres, vacío = sin nombre, que se enseña como
   «Día N»). Comida: tipo obligatorio (los seis del enum, un `radiogroup`) y nombre opcional (1–80). Las longitudes se miden como la
   base (caracteres, no unidades UTF-16). El esquema da CÓDIGOS traducidos por la pantalla; una prueba exige que textos y códigos
   coincidan. Solo hay un formulario de comida abierto a la vez.
6. **Solo dietas, y solo si se pueden editar.** Una rutina enseña que su constructor llegará (T4.12) y no ofrece días de dieta; un plan
   archivado se consulta sin formularios (la RLS tampoco lo dejaría). Un plan activo sí se puede editar: así lo permite la RLS y la
   publicación con versión llega en T4.17.

## Alternativas descartadas

- **Una RPC `add_day`/`add_meal`** que calcule la posición en el servidor: quitaría la carrera, pero añade una migración, su pgTAP y un
  contrato nuevo para algo que la restricción única ya protege. Se reconsiderará con la reordenación (T4.11), que sí necesita
  operaciones atómicas.
- **Pantallas aparte para crear día y comida**: más rutas para un formulario de dos campos.
- **Editar o borrar aquí**: es T4.11 (hecho: ADR 0038, que también reordena y duplica con RPC atómicas); un día mal nombrado no se
  podía corregir hasta entonces.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack) ni contra un PostgREST real: la consulta embebida por la clave compuesta
  `(plan_day_id, plan_id)` de `diet_meals` se ha probado solo con el cliente simulado. Hay que comprobarla en staging antes de
  fiarse (si no resolviera, se leerían días y comidas en dos consultas).
- No se pueden elegir los días de la semana (`weekdays`; desde la ADR 0089, sí) ni la hora (`time_hint`). (Editar, borrar y reordenar días y comidas: T4.11,
  ADR 0038.)
- Una comida todavía no tiene alimentos: dice «Sin alimentos todavía» hasta T4.9.
