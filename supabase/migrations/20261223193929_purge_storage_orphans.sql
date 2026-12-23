-- T9.5 · Migración 038: los archivos de Storage que se quedan sin su fila (ADR 0085).
--
--   orphan_storage_objects()   service_role   los que hay que borrar (la Edge Function `purge-orphans`, que llama un job cada día)
--
-- Un archivo y su fila se escriben en dos pasos que no son una transacción, y borrar una fila no borra su archivo. Quedan sin fila:
--   * una foto que se subió y cuya fila no llegó a guardarse (la app cerrada a medias, sin red, o un permiso retirado entre medias);
--   * lo que se suba por fuera de la app: la política de Storage solo mira la carpeta;
--   * los de una cuenta borrada desde el panel de Supabase, o subidos mientras se borraba (T9.4 vacía la carpeta antes de borrar la cuenta).
-- Son fotos de una persona que nadie ve ni puede borrar desde la app.
--
-- Decisiones:
--   * Manda la fila. Sin fila en `progress_photos` (o en `data_exports`, para el bucket `exports`) el archivo sobra, sea de quien sea.
--   * 24 horas de margen desde que se subió: guardar una foto son segundos, y así nunca se borra una que se está guardando.
--   * Un bucket nuevo NO se barre solo: sin saber qué tabla manda en él, todo parecería huérfano. Hay que añadirlo aquí (lo recuerda la prueba 050).
--   * Aquí solo se listan. Storage no deja borrar por SQL (quitaría la fila y dejaría el archivo): lo hace la función por su API.

create function private.orphan_storage_objects(p_limit integer default 100, p_now timestamptz default now())
returns table (bucket_id text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  return query
  select o.bucket_id, o.name
  from storage.objects o
  where o.created_at <= p_now - interval '24 hours'
    and (
      (o.bucket_id = 'progress-photos' and not exists (select 1 from public.progress_photos p where p.storage_path = o.name))
      or (o.bucket_id = 'exports' and not exists (select 1 from public.data_exports e where e.storage_path = o.name))
    )
  order by o.created_at, o.bucket_id, o.name
  limit p_limit;
end;
$$;
comment on function private.orphan_storage_objects(integer, timestamptz) is
  'Archivos de Storage sin fila que los respalde y subidos hace más de 24 horas, los más antiguos primero. Solo los lista: los borra la Edge Function purge-orphans.';

create function public.orphan_storage_objects(p_limit integer default 100)
returns table (bucket_id text, name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.orphan_storage_objects(p_limit) $$;

revoke all on function private.orphan_storage_objects(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.orphan_storage_objects(integer) from public, anon, authenticated;
grant execute on function private.orphan_storage_objects(integer, timestamptz) to service_role;
grant execute on function public.orphan_storage_objects(integer) to service_role;

-- El job ---------------------------------------------------------------------------------------------------------------------------------------
-- Como `send-push` (032): llama a la función solo si hay algo que borrar y si Vault tiene `project_url` y `purge_orphans_secret`.
create function private.invoke_purge_orphans(p_now timestamptz default now()) returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'project_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'purge_orphans_secret';
  if v_url is null or v_secret is null then
    return false;
  end if;
  if not exists (select 1 from private.orphan_storage_objects(1, p_now)) then
    return false;
  end if;
  perform net.http_post(
    url := v_url || '/functions/v1/purge-orphans',
    body := '{}'::jsonb,
    headers := pg_catalog.jsonb_build_object('Content-Type', 'application/json', 'x-purge-orphans-secret', v_secret),
    timeout_milliseconds := 60000
  );
  return true;
end;
$$;
revoke all on function private.invoke_purge_orphans(timestamptz) from public, anon, authenticated, service_role;

-- `last_count` son los que había al empezar (hasta 1000) y `last_failed`, los que se quedan porque no se ha podido llamar a la función. Si la función
-- falla, se nota en que `last_count` no baja de un día para otro.
create function private.run_purge_orphans_job() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found integer;
  v_called boolean;
begin
  select count(*) into v_found from private.orphan_storage_objects(1000);
  v_called := private.invoke_purge_orphans();
  insert into private.job_runs as j (job, last_run_at, last_count, last_failed, runs)
  values ('purge_orphans', now(), v_found, case when v_called then 0 else v_found end, 1)
  on conflict (job) do update
  set last_run_at = excluded.last_run_at,
      last_count = excluded.last_count,
      last_failed = excluded.last_failed,
      runs = j.runs + 1;
end;
$$;
revoke all on function private.run_purge_orphans_job() from public, anon, authenticated, service_role;
comment on function private.run_purge_orphans_job() is
  'Una pasada diaria del barrido de Storage: llama a purge-orphans si hay archivos sin fila y pone al día su fila de private.job_runs. La programa pg_cron.';

select cron.schedule('purge-orphans', '43 3 * * *', $job$select private.run_purge_orphans_job()$job$);
