# Incidente de seguridad

Para cuando alguien ha visto, cambiado o borrado datos que no debía, o puede haberlo hecho. En la duda, trátalo como incidente: descartarlo después no cuesta nada.

**El orden es: apuntar la hora → contener → averiguar → avisar.** Lo marcado con **[abogado]** está sin revisar (T9.10).

## 1. Los primeros minutos

1. **Apunta la fecha y la hora** a la que te has enterado. Desde ahí cuenta el plazo de 72 horas (§4).
2. **No borres nada**: ni registros, ni cuentas, ni commits. Haz capturas de lo que veas.
3. **Guarda los registros de Supabase ya.** Se borran solos: a las 24 horas en el plan gratuito y a los 7 días en el Pro.
4. Abre un documento **privado** con lo que haces y a qué hora. El repositorio es público: ni un _issue_, ni un PR, ni un mensaje de commit hasta que esté resuelto.

## 2. Contener

| Qué ha pasado | Qué hacer primero |
| --- | --- |
| Se ha filtrado una clave | [`rotar-claves.md`](rotar-claves.md), empezando por retirarla |
| Has perdido el ordenador, o alguien ha entrado en una cuenta tuya | [`rotar-claves.md`](rotar-claves.md) §7 |
| Alguien ve datos de quien no debe (un fallo nuestro) | **Cerrar la API** |
| Han entrado en la cuenta de una persona | **Echarla** y avisarla |
| Se han borrado o estropeado datos | **Cerrar la API** y [`restaurar-copia.md`](restaurar-copia.md) |
| La app publicada tiene el fallo | Cerrar la API; después, [`actualizaciones.md`](actualizaciones.md) si no toca código nativo |
| El fallo es de Supabase, Expo, Sentry o Resend | Seguir su página de estado y su aviso. El plazo de §4 corre igual |

### Cerrar la API

Corta en un par de segundos todas las lecturas y escrituras de datos, para todo el mundo y también para las funciones. La app lo toma por un fallo pasajero del servidor: lo que registren los clientes se queda en su móvil y se envía
al abrir.

```sql
create or replace function private.api_closed() returns void language plpgsql set search_path = '' as $$
begin
  raise sqlstate 'PT503' using message = 'server';
end;
$$;
grant execute on function private.api_closed() to authenticated, service_role;
alter role authenticator set pgrst.db_pre_request = 'private.api_closed';
notify pgrst, 'reload config';
```

El mensaje tiene que ser `server`: con otro, la app lo tomaría por un error desconocido.

**No cierra el inicio de sesión ni las fotos.** Un cliente aún puede descargar las suyas y un enlace ya dado sigue valiendo hasta 60 segundos; el profesional no puede abrir ninguna más. Para anular los enlaces,
[`rotar-claves.md`](rotar-claves.md) §4.

Para abrirla:

```sql
alter role authenticator reset pgrst.db_pre_request;
notify pgrst, 'reload config';
drop function private.api_closed();
```

### Echar a una persona de su cuenta

```sql
delete from auth.sessions where user_id = '<id>';
update auth.users set banned_until = now() + interval '100 years' where id = '<id>';
```

Lo primero cierra sus sesiones y lo segundo impide entrar. **La sesión abierta en ese momento vale hasta una hora más.** Si no puedes esperar, cierra la API o revoca la clave de firma ([`rotar-claves.md`](rotar-claves.md) §4), que
corta a todo el mundo a la vez. Para devolverle el acceso, `banned_until = null` y que recupere la contraseña con el código.

## 3. Averiguar

Responde por escrito, aunque sea con «no se sabe»: qué datos, de cuántas personas, desde cuándo, quién los ha podido ver y si sigue pasando.

- **Quién ha abierto las fichas y las fotos** de una persona, por la app. Si alguien ha llamado a la API por su cuenta, no sale aquí:

  ```sql
  select at, actor_id, action, via from public.access_logs where subject_id = '<id>' order by at desc;
  ```

- **Sesiones abiertas** de una cuenta, con su IP y su dispositivo:

  ```sql
  select created_at, refreshed_at, ip, user_agent from auth.sessions where user_id = '<id>' order by created_at desc;
  ```

- **Lo demás**, en **Logs** del panel de Supabase: API, Auth, Storage y cada función.
- **A quién ve un profesional**: `select client_id, status, started_at, ended_at from public.client_links where professional_id = '<id>';`

La base no apunta cada lectura. Que no conste un acceso no demuestra que no lo hubo.

## 4. Avisar

Decide con el abogado, pero **llámalo el primer día**: el plazo no espera.

- **A la AEPD, en 72 horas** desde que se sabe, salvo que sea improbable que cause daño a alguien (artículo 33 del RGPD). Son datos de salud, así que lo prudente es suponer que sí. Se puede avisar con lo que se sepa y completarlo
  después. Herramienta para decidirlo: [Asesora Brecha](https://www.aepd.es/guias-y-herramientas/herramientas/asesora-brecha).
- **A las personas afectadas, sin demora**, si el riesgo para ellas es alto (artículo 34). Herramienta: [Comunica-Brecha RGPD](https://www.aepd.es/guias-y-herramientas/herramientas/comunica-brecha-rgpd).
- **A los profesionales** de esos clientes. Si evocoach solo trata los datos por encargo suyo, avisarles sin demora es la obligación, y son ellos quienes notifican. **[abogado: quién es el responsable en cada caso]**

A una persona se le dice, en lenguaje llano: qué ha pasado, qué datos suyos, qué puede suponerle, qué hemos hecho, qué puede hacer ella y a quién escribir. Sin datos de salud en el propio correo. **[abogado: texto y canal]**

## 5. Cerrar

1. Arregla la causa, con una prueba que falle sin el arreglo.
2. Abre lo que cerraste y comprueba que la app funciona con una cuenta de cada rol.
3. Guarda el registro **aunque no hubiera que avisar a nadie**: el RGPD obliga a documentar todas las brechas (artículo 33.5). Va en la carpeta privada, nunca en este repositorio: hechos, efectos, medidas y por qué se avisó o no.

## 6. Simulacro

Una vez al año: elige una fila de §2, sigue la guía en staging con un reloj y apunta qué faltaba. Aquí solo va la fecha.

| Fecha | Qué | Resultado |
| --- | --- | --- |
| 2026-12-28 | En local: cerrar y abrir la API, echar a una persona y vetarla | Funciona. La API responde `503` a los 2 segundos y la sesión abierta sigue valiendo hasta que caduca |
| — | Simulacro completo en staging | Pendiente |
