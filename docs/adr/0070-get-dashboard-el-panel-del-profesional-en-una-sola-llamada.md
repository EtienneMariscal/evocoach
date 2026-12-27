# 0070 · `get_dashboard`: el panel del profesional en una sola llamada

- **Estado**: Aceptada. Dos cosas son SUPOSICIONES [S] a validar con profesionales reales: que «adherencia baja» sea «menos de 50 %» y el orden por riesgo
  (inactivos, adherencia baja, check-in sin contestar).
- **Fecha**: 2026-12-17
- **Tarea relacionada**: T8.2 (plan §13, M8: «RPC `get_dashboard` + índices + prueba con 200 clientes»; aceptación: «p95 < 300 ms»). Migración 029.
  Sin dependencias npm nuevas, sin módulos nativos y sin pantalla (la enseña T8.3).

## Contexto

La T8.1 (ADR 0069) dejó calculada, en `client_activity`, la adherencia de siete días de cada cliente y la fecha de su última actividad. Faltaba lo que las
une con el resto de lo que el profesional necesita ver al abrir la app: quién es el cliente, cuántos días lleva sin hacer nada, si tiene un check-in
esperando su revisión o sin contestar, y en qué orden mirarlos. Con 200 clientes, hacerlo en el móvil (una consulta por cliente, o cuatro consultas
que se unen en JavaScript) significaría cientos de peticiones o cientos de filas de más por pantalla, y el plan lo descarta de antemano: «≤ 1 RPC por
pantalla principal» (§8.1).

## Decisiones

1. **Una RPC, una llamada, sin leer ningún registro del cliente.** `public.get_dashboard(p_inactive_days)` devuelve una fila por cliente con vínculo ACTIVO
   de quien llama, ya ordenada. Sale de `client_activity` (la 008, mantenida por triggers y por el job de la 028), `client_links`, `profiles` y los check-ins
   abiertos: nunca recorre comidas, entrenos ni medidas. Por eso su coste no crece con los años de historial de cada cliente.
2. **El patrón de las RPC anteriores (ADR 0012).** La pública es SECURITY INVOKER de una sentencia, con EXECUTE solo para `authenticated`; la lógica es
   `private.get_dashboard`, SECURITY DEFINER con `search_path` vacío, que comprueba ella misma que quien llama es profesional (si no, `forbidden`) y filtra
   por SU `auth.uid()`. Las dos son STABLE: PostgREST las ejecuta en una transacción de solo lectura. La privada lleva un segundo argumento, `p_now`, para
   que las pruebas fijen la hora; la API solo expone `public`, así que nadie lo puede pasar desde fuera.
3. **El `days` del plan (§6.1) es el umbral de inactividad**, de 1 a 30 (el mismo rango que `professional_profiles.inactivity_threshold_days`); fuera de
   rango, `validation`. Sin argumento (nulo) se usa el guardado del profesional, que es lo que cambiará la T8.4 con su pantalla de ajustes. El periodo de la
   adherencia no es un argumento: lo fija el cálculo de la T8.1 (siete días completos que acaban ayer).
4. **Las columnas.** `client_id`, `full_name` (puede ser nulo), `link_started_at`, `last_activity_at`, `days_inactive`, `adherence_7d` (entero; nulo = no
   había nada planificado, no 0 %), `adherence_computed_at` (hasta 15 minutos de retraso), `last_checkin_at`, `checkins_to_review`, `checkins_overdue` y
   `flags`. La prueba compara el texto de `pg_get_function_result` de las dos funciones con el contrato escrito: una columna que cambia sin tocar las
   pruebas rompe el CI.
5. **Días sin actividad: de calendario, en la zona horaria DEL CLIENTE.** Es la diferencia entre el «hoy» del cliente y el día (también suyo) de su última
   actividad, nunca negativa. Si el cliente aún no ha hecho nada, se cuenta desde que empezó el vínculo: un cliente recién vinculado no está «inactivo» el
   primer día, y uno que se vinculó hace una semana y no ha abierto la app, sí. Auckland y Madrid con la misma actividad dan días distintos, y a las 00:30 de
   Madrid ya es otro día aunque en UTC no lo sea; las pruebas fijan ambos casos.
6. **Check-ins: dos cuentas, solo de los abiertos y solo de este profesional.** `checkins_to_review` son los enviados que aún no ha revisado;
   `checkins_overdue`, los pendientes cuyo día (`due_on`, el del cliente) ya pasó. El de «hoy» no cuenta. Un check-in que el cliente tuvo con otro
   profesional (antes de cambiar de vínculo) no cuenta.
7. **Banderas con un vocabulario cerrado y en este orden**: `inactive` (días sin actividad ≥ umbral), `low_adherence` (adherencia con dato y menor que 50 [S]),
   `checkin_overdue` y `checkin_to_review`. La última es trabajo del profesional, no riesgo del cliente: sale como bandera pero no sube al cliente en la
   lista. Una lista de textos y no una columna booleana por bandera para poder añadir una (p. ej. «sin plan») sin cambiar la forma de la respuesta.
8. **El orden es de riesgo** [S]: primero los inactivos, luego los de adherencia baja, luego los que tienen un check-in sin contestar y por último el resto;
   dentro de cada grupo, más días sin actividad primero, menor adherencia primero (sin dato, al final), el nombre sin distinguir mayúsculas (sin nombre, al
   final) y el id, para que sea siempre el mismo. **Tope de 500 filas**, el `CLIENT_LIST_LIMIT` de la lista de clientes (T3.4): lo que se corta es lo de
   menos riesgo. Va en el servidor para que el orden sea uno y se pruebe una vez; la pantalla puede reordenar por nombre sin repetir la regla.
9. **Ningún índice nuevo, medido.** Cada tabla se lee por un índice que ya existe: `client_links_professional_status_idx`, las claves primarias de `profiles`
   y de `client_activity` y `checkins_professional_status_due_idx`, que deja fuera los check-ins revisados (casi todos y los únicos que no dejan de
   crecer): con 200 clientes y dos años de historial (20 868 check-ins) el plan lee 68 filas de `checkins` y 6 páginas. Con tablas tan pequeñas el
   planificador prefiere recorrer `client_links` entera; con `enable_seqscan = off` (que imita una tabla grande) usa el índice. Un índice parcial solo sobre
   los abiertos ahorraría muy poco sobre el que ya existe y habría que mantenerlo: no se añade.

## Límites conocidos (decididos)

- **No anota el acceso**: abrir el panel no escribe en `access_logs` (`view_client`). Llega con el registro de accesos (T9.7), que decidirá si es una fila por
  apertura o por cliente.
- **Una cuenta en periodo de gracia de borrado** se sigue viendo en la lista, como en la de clientes (T3.4); lo resuelve T9.4.
- **Los check-ins sin contestar se acumulan** mientras el cliente no responda (desde T9.9, 28 días como mucho: ADR 0093): `checkins_overdue` puede crecer semana a semana. Es
  lo que hay que ver; la pantalla puede enseñar «3 sin contestar».
- **La adherencia llega con hasta 15 minutos de retraso** (ADR 0069) y `null` si el cliente aún no tiene plan o su fila no se ha calculado. La fecha de
  cálculo viaja en la fila para que la pantalla lo diga.
- **Sin paginación.** 200 filas son 80 KB de JSON (unos 400 bytes cada una) y 500, unos 200 KB: caben en una respuesta. Una cartera mayor necesita otra pantalla, no otra página.
- **Los tipos generados dicen que todo es no nulo** (`supabase gen types` no sabe la nulabilidad de un `returns table`): el repositorio de la T8.3 tiene que
  parsear la respuesta con Zod con `full_name`, `last_activity_at`, `adherence_7d`, `adherence_computed_at` y `last_checkin_at` nulables.
- **El umbral por defecto (3) cuando el profesional no tiene fila en `professional_profiles`** es código defensivo: `complete_onboarding` la crea siempre y
  la clave foránea impide tener clientes sin ella, así que no se puede ver desde fuera.

## Seguridad

- Sin tabla ni política nuevas. `private.get_dashboard` es SECURITY DEFINER (`search_path` vacío), con EXECUTE solo para `authenticated`, y filtra por
  `professional_id = auth.uid()` y `status = 'active'`; `anon` y `service_role` no pueden ejecutar ninguna de las dos (comprobado por pgTAP y por las
  guardas estructurales de `099`).
- Un cliente, quien no ha terminado el alta o una sesión sin usuario no obtienen nada: `forbidden` o `permission denied`. Un profesional solo ve a sus
  clientes con vínculo activo: al terminar el vínculo, el cliente sale del panel en esa misma llamada.
- Lo que devuelve es lo que esa misma persona ya puede leer por RLS de esos clientes (`client_activity`, `client_links`, `profiles`, `checkins`), agregado.
  Ningún valor de peso, medida, comida ni respuesta; los check-ins van solo contados.
- Ningún dato de salud en logs ni en mensajes de error: los errores son los códigos `forbidden` y `validation`.

## Verificado

- `039_dashboard.test.sql`: 52 pruebas (estructura y permisos, quién puede llamarla, el rango del umbral, el contenido y el orden de 16 clientes con su
  hora fijada —incluidas zonas horarias, el límite del día, la medianoche de Madrid, el redondeo, los límites de las banderas y los empates—, el umbral
  guardado frente al pedido, la función pública con la hora de verdad y el vínculo que termina).
- `040_dashboard_load.test.sql`: 19 pruebas con 200 y con 501 clientes y dos años de check-ins cada uno: las cuentas salen de fórmulas, no de la función; el
  orden se comprueba como propiedad; el tope de 500 deja dentro a todos los inactivos y a todos los de check-in sin contestar.
- **Tiempo dentro de la base, 60 llamadas como `authenticated`** (la primera, en frío, entra en la muestra): con 200 clientes, mediana 1,4–1,6 ms y
  p95 2,1–2,5 ms; con 501, mediana 3,3–3,4 ms y p95 3,8–5,4 ms. El criterio era 300 ms.
- **De punta a punta por PostgREST local** (login real con una contraseña de la semilla, 200 clientes con los mismos datos, 100 llamadas HTTP seguidas):
  mediana 7,3 ms, p95 9,4 ms, máximo 13 ms, con una respuesta de 80 KB. Mismo resultado de las comprobaciones de error: un cliente recibe `forbidden`,
  un umbral de 99 recibe `validation` y sin sesión no hay acceso. (Script de una sola vez, no está en el repositorio; deja datos en la base local.)
- Suite pgTAP completa tras `npx supabase db reset`: 44 ficheros, 3 823 pruebas (antes, 42 y 3 752).
- Mutación del SQL de la migración (77 mutantes, uno por cambio, sustituyendo la función en la base local y ejecutando `039` y `040`): 72 murieron de
  entrada. Sobrevivieron cinco y se añadieron las pruebas para tres (la zona horaria de la fecha de la última actividad —un cliente cuya actividad cae a
  las 01:30 del día siguiente en Madrid—, el redondeo hacia el entero más cercano y no hacia arriba —49,40 %— y el orden ascendente por nombre). Los
  otros dos son equivalentes: el valor por defecto del umbral cuando no existe la fila del profesional (inalcanzable, ver «Límites») y leer también los
  check-ins revisados en la agregación (da las mismas cuentas, solo más lento: lo mata la prueba de tiempo de `040` si el equipo está cargado, pero no
  de forma determinista). La huella de las dos funciones es la misma antes y después.

## No verificado

- La pantalla, el repositorio y el esquema Zod (T8.3).
- Nada se ha probado en un móvil: es solo servidor.
- La migración se aplicó a staging el 2026-12-17 con `supabase db push` (sin semilla) y se comprobó allí que figura en el historial, que las dos funciones existen con los permisos esperados (solo `authenticated` ejecuta; la pública es INVOKER y la privada DEFINER, las dos STABLE) y que las columnas son las del contrato. No se ha llamado a la función en staging: no hay profesionales ni clientes reales con los que probarla.
- Los volúmenes reales: la medida es con datos sintéticos y en una base local; el criterio (300 ms) deja dos órdenes de magnitud de margen.

**Actualización (T9.4, ADR 0084, migración 037):** la lista sale de `my_client_ids()`: no aparece quien ha pedido borrar su cuenta, y a un profesional que lo ha pedido le sale vacía.
