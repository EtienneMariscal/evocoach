# 0044 · Publicar y archivar un plan: aviso `plan_published` en cola y RPC `archive_plan`

- **Estado**: Aceptada
- **Fecha**: 2026-12-05
- **Tarea relacionada**: T4.17 (plan §13, M4: «Publicar/archivar + notificación `plan_published` en cola»; aceptación: «Publicar
  archiva el anterior»). Migración 021.

## Contexto

`publish_plan(p_plan_id)` existe desde la migración 006 (T1.12): un borrador de un cliente con vínculo activo pasa a activo (versión 1) y
archiva el activo anterior del mismo cliente y tipo; un plan ya activo sube de versión. Dos cosas se habían dejado a T4.17: encolar el
aviso `plan_published` (la tabla `notifications` llegó después, en la migración 012) y una forma de archivar a mano: la API no puede
escribir `plans.status` (los GRANT de UPDATE no lo incluyen; solo cambian el estado las RPC) y el trigger de `plans` solo deja avanzar
borrador → activo/archivado y activo → archivado. Tampoco había pantalla para ninguna de las dos cosas.

## Decisión

1. **`publish_plan` encola el aviso en la misma transacción** (`create or replace` de `private.publish_plan`, mismo cuerpo y mismos
   errores): una fila `notifications` para el CLIENTE, `kind = plan_published`, `payload = {"plan_id": <uuid>}` (solo identificadores,
   regla 4 de CLAUDE.md; el texto lo compone la app al abrirla), `status = queued` (el envío es de `send-push`, T8.7) y
   `dedupe_key = plan_published:<plan>:<versión>`. Si la publicación falla no queda aviso; si el aviso fallara no se publicaría.
2. **Un aviso por versión publicada.** Publicar un borrador deja la versión 1 y cada «publicar los cambios» de un plan activo sube la
   versión y encola otro aviso: el cliente ya ve los cambios (lee las mismas filas por RLS), pero así sabe que el plan se ha
   actualizado y la versión le sirve para resincronizar (plan §3.5). Un reintento de la misma versión no duplica el aviso:
   `on conflict (user_id, dedupe_key) do nothing`. Los avisos de un plan que se archiva después no se cancelan: el cliente sigue
   viendo el plan archivado en su historial.
3. **`archive_plan(p_plan_id)`**, con el patrón de dos capas de siempre (ADR 0012): `public` SECURITY INVOKER y `private` SECURITY
   DEFINER con `search_path` vacío, EXECUTE solo para `authenticated`. Archiva el plan ACTIVO de un cliente y devuelve el plan. Errores:
   `forbidden` (no es profesional, el plan no existe o no es suyo: no se distinguen) e `invalid_plan_state` (una plantilla, un borrador
   —nunca se publicó y `plans_archived_was_published` lo impide— o un plan ya archivado). No pide vínculo activo: si terminó,
   `end_link` ya archivó el plan. Bloquea solo el plan, así que no hay orden de bloqueos que respetar. No encola ningún aviso.
4. **Qué se puede hacer según el estado** (`planLifecycle`, dominio puro): borrador de un cliente → «Publicar»; activo →
   «Publicar los cambios» y «Archivar»; archivado y plantillas → nada (una plantilla no es de nadie: no se publica ni se archiva).
5. **Pantalla**: `PublishPlan` en `PlanScreen`, encima de «Guardar como plantilla», con un texto que dice qué hará cada botón. Cada paso
   pide CONFIRMACIÓN (`Alert`, como borrar un día): publicar avisa a otra persona y archivar no se deshace. El éxito se ve en el estado
   del plan (que se refresca solo) y en un mensaje con región viva; un fallo sale como aviso con «Reintentar» incluso si la persona ya
   salió de la pantalla (se usa `mutateAsync`: los callbacks de `mutate` no se ejecutan tras desmontarse; ver T4.16).
6. **Qué se invalida**: todo lo de planes de la cuenta (`plansKey`), también si falla. Publicar archiva OTRO plan del cliente y cambia
   este, así que cambian la lista de planes, el plan que se ve y la ficha del cliente. Como `useCreatePlan`, la mutación no espera.
7. **Error nuevo en el catálogo**: `invalid_plan_state` (tipo `conflict`, sin reintento) con su texto en `errors.json`. `plan_empty` ya
   existía y su texto manda a añadir contenido.

## Consecuencias y límites

- **El cliente aún no ve nada**: la pantalla «Hoy» es T5.1 y el envío de la notificación, T8.7; hasta entonces el aviso se queda en
  cola. Tampoco hay todavía un «plan publicado por última vez el…» (la app no lee `version` ni `published_at`).
- **Se puede publicar varias veces seguidas**: cada «publicar los cambios» es una versión y un aviso. Lo frenan la confirmación y el
  botón ocupado; no hay un tope de avisos por cliente y día: se revisó en T10.5 y se acepta (ADR 0097).
- Archivar el plan vigente deja al cliente sin plan de ese tipo hasta que se publique otro (el aviso lo dice en el diálogo).
- **No se ha probado en un móvil** ni contra el PostgREST de staging, y no hay E2E de esta pantalla (Maestro no se ha podido
  ejecutar aquí); sí se probaron la RPC (pgTAP, incluidas las negativas entre inquilinos), el dominio, el repositorio, los hooks y la
  pantalla con el cliente simulado.
- La migración 021 se aplicó a staging con el permiso duradero (dry-run primero).
