-- T9.2 · Migración 035: retirar el consentimiento de los datos de salud tiene efecto (ADR 0082).
--
-- Hasta ahora `record_consent('health_data', false, …)` dejaba constancia y nada más: el profesional seguía leyendo el registro y el
-- cliente seguía añadiendo. El consentimiento explícito es la base del tratamiento (art. 9.2.a del RGPD, plan §7.1), así que retirarlo tiene que
-- pararlo. Qué pasa ahora, en la MISMA transacción que guarda la retirada:
--   1. Termina el vínculo del cliente con `private.end_link` (migración 007): el profesional pierde al instante TODO el acceso (perfil, planes,
--      registro, check-ins y fotos salen de `my_client_ids()`, que exige vínculo activo) y los planes activos se archivan. Se apoya en lo que
--      ya está probado en vez de añadir una condición a cada política: no hay una lista de tablas de la que olvidarse.
--   2. No se puede crear otro vínculo hasta volver a darlo (`client_links_health_consent`): vale para `redeem_invitation` y para
--      `complete_onboarding`, que son los dos sitios que lo crean, y para cualquiera que venga.
--   3. No se guardan más datos de salud. Las comidas, los entrenos y los check-ins ya dependen de un plan activo o del vínculo, que han
--      desaparecido; el peso, las medidas y las fotos no, así que llevan su propio trigger. Las filas que ya estaban no se tocan: el cliente las
--      sigue leyendo y puede borrarlas (y la cuenta entera, T9.4).
-- Volver a darlo es otra fila con `granted = true`: se puede registrar de nuevo, pero el vínculo terminado no revive (hace falta otra invitación).
--
-- «Retirado» es que la última fila de `health_data` diga que no. No tener ninguna NO cuenta como retirado: el alta registra el consentimiento
-- antes de fijar el rol (ADR 0016), así que un cliente sin fila solo existe en los datos de prueba.
--
-- El error es `consent_missing` (P0001), del catálogo de la app: no se reintenta, y un registro que estaba en la cola del móvil aparece con su
-- motivo en «Pendiente de sincronizar». `private.rethrow_sync_error` lo deja pasar tal cual.
--
-- Al canjear se LANZA, y no se devuelve en el `jsonb` como los demás fallos del código (007): deshace el canje y la invitación no se gasta. También
-- deshace ese intento del limitador, pero no regala intentos para adivinar: solo se llega aquí con un código que YA es válido; los que no lo son
-- se devuelven antes y cuentan como siempre.
--
-- Orden de bloqueos: perfil → consentimiento (bloqueo asesor) → vínculo → planes. `complete_onboarding` bloquea primero el perfil (FOR UPDATE) y
-- llega al bloqueo asesor por el trigger; `record_consent` toma ahora el perfil (FOR KEY SHARE, el que ya tomaba la clave foránea al insertar)
-- ANTES del asesor, para que las dos vayan en el mismo orden y no se bloqueen entre sí. Con el asesor, un canje y una retirada simultáneos van
-- uno detrás de otro: o el canje ve la retirada y falla, o la retirada ve el vínculo y lo termina.
--
-- No cubre: `client_profiles` (altura, fecha de nacimiento y objetivo; la app aún no los escribe), el archivo de una foto en Storage subido por
-- fuera de la app (la fila no se puede crear; lo barre T9.5) y una URL de foto ya firmada, que dura 60 s (011).

-- 1. El estado -------------------------------------------------------------------------------------------------------------
create function private.health_consent_withdrawn(p_client uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not c.granted
    from public.consents c
    where c.user_id = p_client and c.purpose = 'health_data'
    order by c.id desc
    limit 1
  ), false);
$$;
-- Nadie la llama por la API: solo los triggers de abajo, que se ejecutan con los permisos de su dueño.
revoke all on function private.health_consent_withdrawn(uuid) from public, anon, authenticated;

-- 2. Sin permiso no hay vínculo nuevo ------------------------------------------------------------------------------------
create function private.require_health_consent_for_link() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- El mismo bloqueo que `record_consent`: una retirada simultánea espera a que este vínculo exista (y lo termina), o este la ve.
  perform pg_advisory_xact_lock(hashtextextended('consent:' || new.client_id::text || ':health_data', 0));
  if private.health_consent_withdrawn(new.client_id) then
    raise exception 'consent_missing' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.require_health_consent_for_link() from public, anon, authenticated;

create trigger client_links_health_consent
before insert on public.client_links
for each row when (new.status <> 'ended')
execute function private.require_health_consent_for_link();

-- 3. Sin permiso no se guardan datos de salud ----------------------------------------------------------------------------
create function private.require_health_consent() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.health_consent_withdrawn(new.client_id) then
    raise exception 'consent_missing' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.require_health_consent() from public, anon, authenticated;

create trigger body_measurements_health_consent
before insert or update on public.body_measurements
for each row execute function private.require_health_consent();

create trigger progress_photos_health_consent
before insert on public.progress_photos
for each row execute function private.require_health_consent();

-- 4. Retirarlo termina el vínculo ------------------------------------------------------------------------------------------
-- Igual que en la 011 salvo el perfil bloqueado al principio y el bloque marcado como T9.2.
create or replace function private.record_consent(
  p_purpose public.consent_purpose,
  p_granted boolean,
  p_policy_version text,
  p_text_hash text,
  p_source text
) returns public.consents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_last public.consents%rowtype;
  v_row public.consents%rowtype;
  v_link uuid;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.hit_rate_limit('record_consent', 30, interval '1 hour');
  perform 1 from public.profiles p where p.id = v_uid for key share;
  -- Dos llamadas del mismo usuario y finalidad se serializan (hasta que la primera confirma): así el orden por id es el de
  -- confirmación y una retirada no se pierde detrás de una concesión simultánea.
  perform pg_advisory_xact_lock(hashtextextended('consent:' || v_uid::text || ':' || p_purpose::text, 0));
  -- T9.2: va antes de mirar lo vigente, así repetir una retirada también termina un vínculo que se quedara abierto (las anteriores a esta
  -- migración no lo hacían).
  if p_purpose = 'health_data' and not p_granted then
    for v_link in
      select l.id from public.client_links l where l.client_id = v_uid and l.status <> 'ended'
    loop
      perform private.end_link(v_link);
    end loop;
  end if;
  select * into v_last
  from public.consents c
  where c.user_id = v_uid and c.purpose = p_purpose
  order by c.id desc
  limit 1;
  if found and v_last.granted = p_granted and v_last.policy_version = p_policy_version then
    return v_last;
  end if;
  insert into public.consents (user_id, purpose, granted, policy_version, source, text_hash)
  values (v_uid, p_purpose, p_granted, p_policy_version, coalesce(p_source, 'app'), p_text_hash)
  returning * into v_row;
  return v_row;
end;
$$;
