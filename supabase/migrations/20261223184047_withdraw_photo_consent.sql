-- T9.3 · Migración 036: con el permiso de las fotos retirado no se guarda ninguna más (ADR 0083).
--
-- Que el profesional deje de verlas ya lo hace la base desde la 011 y la 023: su lectura de `progress_photos` y cada petición a
-- `request_photo_access` vuelven a mirar el consentimiento vigente. Lo que faltaba es el otro lado: el permiso dice «Permito guardar mis fotos
-- de progreso», pero solo lo comprobaba la pantalla, con lo que tuviera en memoria. Un segundo móvil del cliente que aún lo creyera concedido
-- seguía guardando fotos después de retirarlo. Ahora lo rechaza la base, con el mismo error y la misma forma que los datos de salud (035).
--
-- «Retirado» es que la última respuesta de `progress_photos` sea que no: lo es también quien dijo que no en el alta. No haber respondido NO cuenta
-- (sigue siendo la decisión abierta de la 011: T0.14, §5.4). Las fotos que ya estaban no se tocan: el cliente las ve y puede borrarlas.
--
-- `consent_missing` es definitivo: la app retira el archivo que acababa de subir (`photosRepository.save`). Uno subido por fuera de la app se
-- queda sin fila: lo barre T9.5.
create function private.require_photo_consent() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce((
    select c.granted
    from public.consents c
    where c.user_id = new.client_id and c.purpose = 'progress_photos'
    order by c.id desc
    limit 1
  ), true) then
    raise exception 'consent_missing' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
-- Nadie la llama por la API: solo el trigger, que se ejecuta con los permisos de su dueño.
revoke all on function private.require_photo_consent() from public, anon, authenticated;

create trigger progress_photos_photo_consent
before insert on public.progress_photos
for each row execute function private.require_photo_consent();
