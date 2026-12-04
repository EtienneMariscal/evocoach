# 0037 · Constructor de dieta III: objetivos diarios de kcal y macros, y aviso por día cuando se apartan

- **Estado**: Aceptada
- **Fecha**: 2026-12-04
- **Tarea relacionada**: T4.10 (plan §13, M4: «Constructor de dieta III: objetivos kcal/macros + avisos»; aceptación: «Aviso si se
  desvía del objetivo»). Sigue a alimentos y totales (ADR 0036).

## Contexto

La migración 005 ya tiene en `plans` las columnas `kcal_target`, `protein_target_g`, `carbs_target_g` y `fat_target_g`
(`numeric(6, 1)`, todas opcionales) con dos restricciones —`plans_targets_diet_only` (solo las dietas los llevan) y
`plans_targets_range` (kcal de 0 a 10 000, cada macro de 0 a 1000)— y su `GRANT` de `insert` y de `update`. El trigger
`protect_plan` los bloquea solo en un plan ARCHIVADO. Falta la pantalla para fijarlos y que el constructor avise cuando un día se
aparta de ellos.

## Decisión

1. **Sin migración.** La tabla, la RLS, los rangos y los permisos de columna ya son los que hacen falta. El repositorio añade
   `updateTargets(planId, targets)`, un `UPDATE` de las cuatro columnas a la vez: un campo vacío se guarda como `null` («sin
   objetivo»), no como «no tocar», porque la tarjeta enseña el conjunto completo. Como en `updateItemQuantity` (ADR 0036), un
   `UPDATE` que la RLS deja sin filas (plan archivado o ajeno) no da error: se convierte en `not_found`.
2. **Los objetivos son DIARIOS y valen para cada día del plan.** Un día de entreno y uno de descanso se comparan con lo mismo. Por eso
   el aviso es por DÍA (junto al «Total del día») y no por comida: una comida sola no tiene objetivo.
3. **Se leen con la estructura del plan, no con `PlanSummary`.** `structureRepository.read` pide las cuatro columnas en la misma
   consulta y devuelve `PlanStructure.targets` (`DietTargets`; `NO_TARGETS` si no hay). `PlanSummary` y la lista de planes no cambian:
   no necesitan los objetivos y no se les piden columnas de más.
4. **El aviso es un aviso, no un error.** No impide guardar ni reordenar nada: el profesional manda. La comparación
   (`targetDeviations`) es dominio puro, en centésimas ENTERAS como el resto de la aritmética de macros (T4.1), sin coma flotante:
   estar JUSTO en el límite está dentro y un céntimo más, fuera. Solo se comparan las métricas con objetivo; un objetivo de 0 no
   tolera nada. Un día sin alimentos no avisa (no tiene qué comparar).
5. **Tolerancia fija de ±5 % del propio objetivo** (`DEVIATION_TOLERANCE_PERCENT`): 100 kcal sobre 2000, 7,5 g sobre 150 g. Es lo
   corriente en una pauta y absorbe el redondeo de las raciones. No es configurable todavía (ver límites).
6. **El estado nunca va solo por color.** Cada línea lleva una flecha de texto (▼ por debajo, ▲ por encima, ✓ dentro) oculta al lector
   de pantalla —el texto de al lado ya dice «por debajo», «por encima» o «dentro del objetivo»— y el tono `warning`/`success`, que
   ya tiene el contraste AA comprobado sobre cada superficie. El contenedor es una región viva (`polite`): el aviso cambia al añadir
   o quitar alimentos y se anuncia.
7. **Formulario con coma o punto**, cada campo opcional, con tres códigos de error (`targetInvalid`, `kcalTargetRange`,
   `macroTargetRange`) que la pantalla traduce. El texto de un objetivo guardado vuelve al campo con `targetToText` y NO con
   `formatDecimal`: éste escribiría «10.000» y `parseDecimal` lo leería como 10.
8. **Solo dietas editables** (como en ADR 0035 y 0036): una rutina no tiene tarjeta de objetivos y un plan archivado enseña los suyos
   y el aviso sin botón de cambiar.

## Alternativas descartadas

- **Objetivos por comida o por tipo de día**: el modelo guarda un único conjunto por plan; sería una migración y otro constructor.
- **Avisar con un error que bloquee el guardado**: impide montar un día a medias, que es justo cómo se construye.
- **Tolerancia absoluta (± 100 kcal, ± 5 g)**: no escala entre una pauta de 1500 kcal y una de 3500, ni entre proteínas y grasas.
- **Pedir los objetivos en `PlanSummary`**: ensancha la consulta de la lista de planes para un dato que solo usa el constructor.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack, que la flecha oculta no se lea) ni contra un PostgREST real.
- La tolerancia es fija: ajustarla por profesional o por plan sería una columna nueva (migración) y una decisión de producto.
- Cambiar los objetivos de un plan ACTIVO no sube `plans.version` (llegará con la publicación, T4.17): el cliente no lee todavía los
  objetivos.
- Los objetivos no se copian al asignar una plantilla ni al duplicar un plan: eso lo decidirán `assign_template` (T4.16) y
  `duplicate_plan`.
- La fibra no tiene objetivo (el modelo no lo tiene).
