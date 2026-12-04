# 0036 · Constructor de dieta II: alimentos con cantidad, totales de la comida y del día, y el selector unido por la ruta

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.9 (plan §13, M4: «Constructor de dieta II: alimentos, cantidades, totales en vivo»; aceptación: «Totales =
  trigger de BD»). Sigue a días y comidas (ADR 0035) y usa el dominio de macros (T4.1) y la búsqueda de alimentos (ADR 0029).

## Contexto

La migración 005 ya tiene `diet_meal_items` con su RLS y dos triggers: `fill_diet_item_plan` deduce `plan_id` de la comida y
`snapshot_diet_item` copia en el ítem el nombre del alimento y sus macros para la cantidad elegida
(`round(valor_por_100g · cantidad / 100, 2)`). La app solo escribe `meal_id, position, food_id, quantity_g, portion_id, notes`.
Falta la pantalla que añade alimentos y enseña los totales.

## Decisión

1. **Sin migración.** Las columnas insertables y editables del `GRANT` bastan. El repositorio manda un objeto EXACTO
   (`meal_id, position, food_id, quantity_g`): nunca el plan, el nombre ni los macros, que son del trigger. Los tipos generados los
   exigen en el alta, y se salvan con un `@ts-expect-error` motivado, como en las comidas (ADR 0035).
2. **«Totales = trigger de BD» por construcción.** Los totales de una comida y de un día (`mealTotals`, `dayTotals`) suman la COPIA que
   guardó la base de datos en cada ítem, leída en la misma consulta que el plan (se extiende `structureRepository.read` con
   `diet_meal_items(…)` embebido). La app no recalcula lo guardado: al añadir, cambiar la cantidad o quitar, se vuelve a leer el plan.
   La VISTA PREVIA del paso de la cantidad usa `itemMacros` (T4.1), que hace la misma cuenta que el trigger en centésimas enteras, así
   que lo que se ve al escribir es lo que se guarda.
3. **El selector es de `library` y lo une la ruta.** La Biblioteca ya importa de `plans` (su pestaña «Plantillas»); si `plans` importara
   de `library` habría un ciclo (`no-circular`). Se invierte la dependencia en la composición: `plans` define el contrato
   (`FoodPickerComponent`: un componente con `onSelect(PickedFood)`; `PickedFood` es la forma mínima de un alimento y un `Food` de
   `library` ya la cumple) y la ruta `src/app/professional/plan/[id]/add-food.tsx` pasa `FoodPicker` a `AddFoodScreen`. El mismo patrón
   servirá para el selector de ejercicios (T4.12). `FoodPicker` y la pantalla Alimentos comparten `FoodSearchList` (buscador con retraso,
   tope de 50, errores, atribución de Open Food Facts): solo cambia qué hace tocar una fila (editar el propio, o elegir).
4. **Dos pasos en una pantalla** (`/professional/plan/[id]/add-food?meal=…`): elegir el alimento y decir los gramos. La cantidad empieza
   en 100 g (los macros del selector van por 100 g), admite coma o punto, se redondea a la centésima como `numeric(7, 2)` y debe estar
   entre 0,01 y 5000 g (`isValidQuantityG`). El esquema da códigos (`quantityRequired`, `quantityInvalid`, `quantityRange`) que la
   pantalla traduce. Al guardar vuelve al plan.
5. **Cambiar la cantidad y quitar, en la propia fila.** «Cambiar cantidad» abre el mismo campo con la cantidad actual y «Quitar» borra
   al instante (un alimento se vuelve a añadir en dos toques; la confirmación llegará con el borrado de comidas y días, T4.11). Un
   `UPDATE` que la RLS deja sin filas (plan archivado, alimento ya quitado) no da error: el repositorio lo convierte en `not_found`.
   Un alimento que se borró del catálogo (`food_id` nulo) conserva su copia pero el trigger no deja cambiarle la cantidad: solo se
   puede quitar.
6. **Cifras.** Las kcal se enseñan enteras y los gramos con un decimal (los valores guardados son a la centésima). La fibra es opcional
   en el catálogo: un total con algún alimento sin fibra dice «incompleta», y sin fibra en ninguno, «sin datos» (que no es un 0).
7. **Solo dietas editables** (como en ADR 0035): un plan archivado enseña los alimentos y los totales sin botones.

## Alternativas descartadas

- **Que `plans` importe `FoodPicker` de `library`**: ciclo de módulos. Mover la pestaña «Plantillas» fuera de la Biblioteca cambiaba
  una decisión de T4.7 por esto.
- **Duplicar la búsqueda de alimentos en `plans`**: un segundo repositorio de la misma RPC y dos listas que se desalinean.
- **Calcular los macros en la app y mandarlos**: el `GRANT` no los deja escribir, y dos fuentes de verdad acabarían distintas.
- **Una RPC `add_item`** con la posición en el servidor: lo mismo que se descartó para días y comidas; se reconsiderará con la
  reordenación (T4.11).

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack) ni contra un PostgREST real: la consulta con tres niveles embebidos
  (`plan_days → diet_meals → diet_meal_items`, por las claves compuestas `(plan_day_id, plan_id)` y `(meal_id, plan_id)`) se ha
  probado solo con el cliente simulado. Hay que comprobarla en staging (si no resolviera, se leerían en consultas separadas).
- Sin raciones (`portion_id`: la cantidad se escribe siempre en gramos), sin notas por alimento (`notes`) y sin reordenar los
  alimentos (T4.11). Un mismo alimento puede estar dos veces en una comida.
- Un plan activo se edita sin subir `plans.version` (llega con la publicación, T4.17): el cliente no lee todavía los planes.
