# 0042 · Guardar un plan como plantilla: RPC `save_as_template` y botón en el plan del cliente

- **Estado**: Aceptada
- **Fecha**: 2026-12-05
- **Tarea relacionada**: T4.15 (plan §13, M4: «Plantillas: guardar como plantilla + biblioteca»; aceptación: «Plantilla visible solo para su
  dueño»). Lo que sigue en T4.16 (asignar una plantilla a un cliente desde la app) y T4.17 (publicar y archivar) no está aquí.

## Contexto

Las plantillas ya existían a medias: un plan con `client_id` nulo, que solo ve su dueño (RLS de la migración 005), y la sección
«Plantillas» de la Biblioteca (T4.7, ADR 0034) las lista y deja crear una VACÍA. Lo que faltaba para que sean útiles es la otra
dirección: un profesional monta un plan para un cliente y quiere conservarlo como base para otros. Las RPC de la migración 006
(`assign_template`, `duplicate_plan`) copian de plantilla a plan y de plan a plan del mismo dueño y cliente, pero ninguna convierte un
plan de un cliente en una plantilla.

## Decisión

1. **RPC `public.save_as_template(p_plan_id, p_name default null) → uuid`** (migración 020), con el patrón de dos capas de la ADR 0012:
   `public` SECURITY INVOKER de una sola sentencia y `private` SECURITY DEFINER con `search_path` vacío, `EXECUTE` solo para
   `authenticated`. Usa `private.copy_plan_tree` (la copia fiel de la 006: ids nuevos, nombres y macros tal cual estaban, sin recalcular
   con el catálogo de hoy), así que es la misma copia que `assign_template` y `duplicate_plan`, no una segunda implementación.
2. **Qué es la plantilla que sale**: sin cliente, en borrador, sin fechas, sin publicación, versión 1 y SIN plantilla de origen
   (`source_template_id` nulo: no «viene de» nada). Lleva el tipo, el nombre (el que se pase, o el del original), la descripción y los
   objetivos de kcal y macros. El plan de origen no cambia (se bloquea `for share` mientras se copia).
3. **Quién puede**: el profesional dueño del plan; si el plan es de un cliente, ese cliente debe seguir con vínculo ACTIVO con quien
   llama (igual que `duplicate_plan`). Un plan archivado o activo también se puede guardar. Un plan ajeno, uno que no existe y uno de un
   cliente ya desvinculado dan el mismo `forbidden` (42501): no se distinguen. Tras el fin del vínculo el profesional pierde el acceso a
   los planes de ese cliente, pero conserva las plantillas que ya había guardado (son suyas, no del cliente).
4. **Guardar como plantilla una plantilla equivale a duplicarla.** No se rechaza con un error propio (haría falta un código nuevo en el
   catálogo para algo inofensivo e inalcanzable desde la app, que solo ofrece el botón en planes de un cliente).
5. **«Visible solo para su dueño»** lo da la RLS que ya había (`plans` y las tablas hijas leen una plantilla solo si
   `professional_id = auth.uid()`); esta tarea no toca ninguna política. La prueba pgTAP lo comprueba con la plantilla recién guardada:
   otro profesional, uno sin vínculos y el propio cliente de quien salió no ven ni el plan ni sus días ni sus alimentos.
6. **UI**: `SaveAsTemplate` en `PlanScreen`, solo si `plan.clientId !== null`: un botón «Guardar como plantilla» que despliega un
   formulario con el nombre propuesto (el del plan; mismo esquema y textos de validación que el nombre de un plan). Al terminar abre la
   plantilla nueva: su cabecera con el nombre es la confirmación (la app no tiene aún avisos de éxito). Los fallos salen como aviso con
   el texto de su código; con «Reintentar» solo si es transitorio. El hook invalida solo la lista de plantillas y no espera a que se
   refresque (como `useCreatePlan`).
7. **Biblioteca**: no cambia más que el texto de introducción de la sección, que ahora dice cómo se crea una a partir de un plan.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack) ni contra el PostgREST de staging, y no hay E2E (Maestro no se ha podido
  ejecutar aquí). Sí se probaron la migración y su comportamiento en pgTAP (43 casos: estructura y permisos, copia fiel de dieta y de
  rutina, objetivos, ids nuevos, independencia en los dos sentidos, errores, visibilidad y fin del vínculo), el repositorio, el hook y
  la pantalla con el cliente simulado.
- Un nombre inválido (vacío o de más de 120 caracteres) se valida en la app antes de llamar; la base de datos lo rechaza igualmente
  (`plans_name_valid`, 23514).
- Cada llamada copia un árbol entero: desde T10.5 hay un tope de planes por profesional, en total y por hora (ADR 0097).
- No se pide confirmación al guardar: no destruye nada y no hay aún borrado de planes (T4.17 trae publicar y archivar): una plantilla sobrante
  se queda en la Biblioteca.
- Renombrar o borrar una plantilla desde la lista no está: se ve en T4.16/T4.17.
- La migración 020 está aplicada en la base local y se aplica a staging con el permiso vigente, tras `--dry-run`.
