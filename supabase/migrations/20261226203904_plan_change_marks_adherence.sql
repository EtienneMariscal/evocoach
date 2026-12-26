-- Migración 039: publicar o archivar un plan deja pendiente la adherencia del cliente (hallazgo de la prueba en el móvil del 2026-12-25).
--
-- El fallo: el Panel del profesional enseñaba 19 % y el cliente veía 14 %. `client_activity.adherence_7d` solo se recalculaba cuando el cliente escribía
-- algo o al cambiar su día (migración 028), pero la cifra depende también de sus planes VIGENTES: publicar o archivar cambia lo planificado de los siete
-- días que se cuentan, y el Panel se quedaba con la cifra vieja hasta la medianoche del cliente.
--
-- El arreglo: un trigger en `plans` que hace lo mismo que `touch_client_activity` con las escrituras del cliente, dejar `adherence_computed_at` en nulo.
-- El job `refresh-client-activity` lo ve en su pasada siguiente (15 minutos como mucho). No recalcula aquí mismo a propósito: un fallo de la cuenta
-- impediría publicar, y el Panel ya convive con ese retraso en todo lo demás (ADR 0069).
--
-- Qué lo dispara: un cambio de `status` (publicar un borrador, archivar, el archivado del plan anterior y el de terminar el vínculo), de `version`
-- («Publicar los cambios» de un plan activo: sus comidas, sus días o los días de la semana han podido cambiar), de `published_at` o de `starts_on` (desde
-- cuándo cuenta). Renombrar o cambiar los objetivos no toca la adherencia. Editar los días o las comidas de un plan activo SIN publicar los cambios no
-- marca nada: se corrige al publicarlos o al día siguiente, como hasta ahora.
--
-- No toca `last_activity_at`: que el profesional publique no es actividad del cliente (contaría para la alerta de inactividad, T8.8). Si el cliente aún no
-- tiene fila no hace falta crearla: el job ya trata la que falta como pendiente. No hay trigger de borrado, por lo mismo que en la 028.

create function private.mark_adherence_stale() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.client_activity a
  set adherence_computed_at = null
  where a.client_id = new.client_id and a.adherence_computed_at is not null;
  return null;
end;
$$;
revoke all on function private.mark_adherence_stale() from public, anon, authenticated, service_role;
comment on function private.mark_adherence_stale() is
  'Trigger de plans: deja pendiente de recalcular la adherencia del cliente cuando cambia qué plan tiene vigente, su versión o desde cuándo cuenta.';

create trigger plans_mark_adherence_stale
after update on public.plans
for each row
when (
  new.client_id is not null
  and (old.status, old.version, old.published_at, old.starts_on)
    is distinct from (new.status, new.version, new.published_at, new.starts_on)
)
execute function private.mark_adherence_stale();
