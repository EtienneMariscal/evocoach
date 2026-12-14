-- T7.3 · Migración 023: `request_photo_access`, la autorización, el límite y el registro del acceso a una foto de progreso.
--
-- La foto de un cliente la ve su dueño (con su sesión, por la RLS de Storage) y, con el vínculo activo y el consentimiento de
-- fotos del cliente, su profesional. El profesional NO tiene ninguna política sobre `storage.objects` (013): el archivo solo se lo
-- entrega la Edge Function `photo-access`, que firma una URL de 60 s con la clave secreta. Lo que decide SI se firma, y deja
-- constancia, es esta RPC. La función solo recibe el id de la foto del que llama y firma la ruta que esta RPC devuelve: nunca
-- una ruta que mande el profesional (013).
--
-- Por qué en SQL y no en la función: la autorización, el límite y el registro quedan en UNA transacción bajo pgTAP en CI (la
-- función corre en Deno, que el CI no ejecuta) y comparten con la política de lectura de `progress_photos` el mismo ayudante
-- (`private.my_photo_client_ids`, 011): una foto se puede pedir si y solo si la RLS deja leer su fila (lo comprueba la prueba 031
-- en las 18 combinaciones de seis cuentas y tres fotos). Se vuelve a comprobar vínculo y consentimiento en CADA petición.
--
-- Qué hace `private.request_photo_access(p_photo_id)`, como el usuario de la sesión:
--   1. Sin usuario en el JWT: `forbidden` (42501).
--   2. Limita a 120 peticiones cada 10 minutos por usuario (`rate_limited`, P0001; el contador de lo rechazado se revierte
--      con la transacción). Acota el ritmo al que un profesional vinculado puede extraer fotos y llenar el registro del cliente.
--   3. Busca la foto: del propio usuario, o de un cliente de `my_photo_client_ids()` (vínculo activo y consentimiento vigente
--      de fotos). Si no existe, es de otro o no está consentida: `forbidden`. No se distingue una cosa de otra (no se enseña qué
--      ids existen).
--   4. Si quien pide NO es el dueño, escribe en `access_logs` (`view_photo`, `progress_photo`, el id de la foto, vía
--      `photo-access`) en la misma transacción: sin registro no hay ruta y, por tanto, no hay URL. El dueño que mira sus propias
--      fotos no deja registro: el registro es de los accesos de OTROS a sus datos (plan §7.2).
--   5. Devuelve `storage_path`, la ruta que guarda la fila (`{cliente}/{foto}.jpg`, atada por CHECK en la 008).
--
-- Escribir en `access_logs` lo hace esta función (SECURITY DEFINER, dueño de la tabla) y NO se concede ningún permiso de
-- escritura a `service_role` (011 lo dejaba abierto «a T7.3»): así quien firma, que es la única pieza con la clave secreta, no
-- puede tocar el registro. El orden queda «registrar y después firmar»: si la firma falla, el registro dice que alguien pidió
-- la foto sin llegar a recibirla (sobreinforma; la alternativa, firmar antes, permitiría una URL sin registro).
--
-- Dos capas, como el resto de las RPC (ADR 0012): `public.request_photo_access` (SECURITY INVOKER, una sentencia, la única que
-- ve la API) llama a la lógica SECURITY DEFINER de `private`. Ambas con `search_path` vacío y EXECUTE solo para `authenticated`.
-- La llamada directa por la API (sin la Edge Function) registra el acceso igual y devuelve una ruta que el que llama ya podía
-- leer en `progress_photos`: no se puede abrir con ella, porque la lectura de Storage del profesional no existe.
--
-- No cubre: una URL ya firmada sobrevive a la retirada del consentimiento hasta que caduque, 60 s (011); el registro de la
-- lectura de la ficha del cliente y de sus otros datos (`log_client_access`, T9.7); la tabla `access_logs` no se limpia aquí (T9.9).

create function private.request_photo_access(p_photo_id uuid) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_client uuid;
  v_path text;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.hit_rate_limit('photo_access', 120, interval '10 minutes');
  select p.client_id, p.storage_path into v_client, v_path
  from public.progress_photos p
  where p.id = p_photo_id
    and (p.client_id = v_uid or p.client_id in (select private.my_photo_client_ids()));
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_client <> v_uid then
    insert into public.access_logs (actor_id, subject_id, action, resource_type, resource_id, via)
    values (v_uid, v_client, 'view_photo', 'progress_photo', p_photo_id, 'photo-access');
  end if;
  return v_path;
end;
$$;
revoke all on function private.request_photo_access(uuid) from public, anon;
grant execute on function private.request_photo_access(uuid) to authenticated;

create function public.request_photo_access(p_photo_id uuid) returns text
language sql
security invoker
set search_path = ''
as $$
  select private.request_photo_access(p_photo_id);
$$;
revoke all on function public.request_photo_access(uuid) from public, anon;
grant execute on function public.request_photo_access(uuid) to authenticated;
comment on function public.request_photo_access(uuid) is
  'Autoriza el acceso a una foto de progreso (la propia, o la de un cliente vinculado que consiente), lo registra si no es la propia y devuelve su ruta en Storage. Errores: forbidden, rate_limited (120 cada 10 minutos).';
