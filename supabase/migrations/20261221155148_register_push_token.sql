-- T8.5 · Migración 031: registrar el token push de este dispositivo (register_push_token).
--
-- La tabla `push_tokens` (migración 012) ya deja a cada usuario insertar, editar y borrar SUS dispositivos bajo RLS. Lo que no resuelve
-- (lo dejó escrito como pendiente la propia 012) es el mismo móvil con DOS cuentas: el token de Expo es del dispositivo, no de la
-- persona, y es único en la tabla (`push_tokens_token_body_key`, sobre lo de dentro de los corchetes). Si la cuenta A cerró la sesión sin
-- poder revocarlo (sin red, o el sistema mató la app) y entra la cuenta B en ese móvil, el INSERT de B choca con la fila de A (23505) y B no
-- puede tocarla por RLS: se quedaría sin avisos. Esta RPC lo reasigna.
--
-- Qué hace `register_push_token(p_expo_token, p_platform, p_device_label)`, para quien llama (cualquier usuario con sesión, con o sin
-- rol: el token se registra antes de elegirlo y no es un dato de salud):
--   * si el token no existe, lo crea para quien llama;
--   * si ya es suyo, con el mismo texto y la misma plataforma, lo reactiva (`revoked_at` e `invalidated_at` a nulo) y refresca la
--     etiqueta; el trigger `push_tokens_protect` refresca `last_seen_at`. Un token que la app acaba de pedir al proveedor y que sigue
--     vivo borra la marca de «muerto» que dejó `send-push` (T8.7): si siguiera muerto, el siguiente envío la vuelve a poner;
--   * si es de OTRA cuenta, o es el mismo dispositivo con el otro prefijo (`ExponentPushToken[x]` y `ExpoPushToken[x]` son el mismo
--     para Expo) o con otra plataforma, borra esa fila y crea la de quien llama. Es un borrado, no un cambio de dueño, porque el trigger
--     no deja cambiar el dueño, el token ni la plataforma de una fila.
-- Devuelve el `id` de la fila. Una sola sentencia atómica: si algo falla, la fila ajena sigue ahí.
--
-- Errores estables (el mensaje es el código; el cliente los traduce con i18n):
--   `forbidden`  (42501) sin sesión;
--   `validation` (22023) el token no tiene la forma de Expo (la misma comprobación que `push_tokens_expo_token_format`) o la plataforma
--                no es `android` ni `ios`; la etiqueta la valida la propia tabla (23514, que la API traduce igual a `validation`).
--
-- Lo que implica «reasignar»: quien conozca el token de un dispositivo ajeno puede quitárselo a su dueño registrándolo con su cuenta. El
-- token no se enseña a nadie (la RLS solo deja leer los propios y nada lo devuelve a un tercero) y un aviso solo lleva identificadores,
-- nunca datos de salud (012). Quien lo robara recibiría avisos ajenos, no podría leer nada con ellos. Se acepta; el tope de dispositivos por
-- usuario y la limitación de ritmo llegan en T10.5. Dos registros a la vez del mismo token nuevo: uno gana y el otro recibe 23505
-- (`conflict`), y repetir sale bien.
--
-- Patrón de las RPC anteriores (ADR 0012): `public.register_push_token` SECURITY INVOKER de una sentencia con EXECUTE solo para
-- `authenticated`, y `private.register_push_token` SECURITY DEFINER con `search_path` vacío que comprueba ella misma quién llama y no
-- toca más que `push_tokens`.
--
-- Fuera de esta migración, a propósito: revocar el token al cerrar la sesión (es un UPDATE de `revoked_at` bajo RLS, ya permitido por la
-- 012), el envío (T8.7) y el tope de dispositivos (T10.5).

create function private.register_push_token(p_expo_token text, p_platform text, p_device_label text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text;
  v_row public.push_tokens;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- La misma forma que `push_tokens_expo_token_format` y `push_tokens_platform_valid`: antes de borrar nada.
  if p_expo_token is null
    or p_expo_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,100}\]$'
    or p_platform is null
    or p_platform not in ('android', 'ios') then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Lo de dentro de los corchetes: la expresión del índice único `push_tokens_token_body_key`, que así se usa y garantiza una sola fila.
  v_body := substring(p_expo_token from '\[(.*)\]$');
  select * into v_row
  from public.push_tokens t
  where substring(t.expo_token from '\[(.*)\]$') = v_body
  for update;

  if found and v_row.user_id = v_uid and v_row.expo_token = p_expo_token and v_row.platform = p_platform then
    update public.push_tokens
    set revoked_at = null, invalidated_at = null, device_label = p_device_label
    where id = v_row.id;
    return v_row.id;
  end if;

  if found then
    delete from public.push_tokens where id = v_row.id;
  end if;
  insert into public.push_tokens (user_id, expo_token, platform, device_label)
  values (v_uid, p_expo_token, p_platform, p_device_label)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.register_push_token(text, text, text) from public, anon;
grant execute on function private.register_push_token(text, text, text) to authenticated;

create function public.register_push_token(p_expo_token text, p_platform text, p_device_label text default null)
returns uuid
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.register_push_token(p_expo_token, p_platform, p_device_label);
$$;
revoke all on function public.register_push_token(text, text, text) from public, anon;
grant execute on function public.register_push_token(text, text, text) to authenticated;
