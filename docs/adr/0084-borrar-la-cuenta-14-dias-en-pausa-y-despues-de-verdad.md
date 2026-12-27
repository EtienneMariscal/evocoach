# 0084 · Borrar la cuenta: 14 días en pausa y después, de verdad

- **Estado**: Aceptada. Pendiente de validar con el abogado (T0.14, `docs/legal/t0-14-consulta-gestoria.md` §5.5 y §5.13).
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T9.4 («`delete-account` + UI (doble confirmación, gracia 14 d)», aceptación: «Cancelable durante la gracia»). Migración 037 y función `delete-account`, sin
  dependencias ni módulos nativos nuevos. **La función no está desplegada y nada se ha probado en un móvil.**

## Contexto

El art. 17 del RGPD, Google Play y Apple exigen poder borrar la cuenta desde la app. El plan pide 14 días para arrepentirse. La tabla `deletion_requests` existía desde la 011, y varios
jobs ya miraban `profiles.deleted_at`, pero nada escribía ninguna de las dos.

## Decisión

**1. Durante la gracia la cuenta está en pausa, no a medio borrar.** Pedirlo solo marca la cuenta (`deleted_at`) y corta el **acceso**; cancelarlo devuelve todo como estaba. Por eso no
termina el vínculo: sería definitivo, y un profesional que se equivocara perdería a todos sus clientes.

| Quién lo pide | Qué pasa al momento                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Cliente       | Su profesional deja de verlo entero: lista, ficha, panel, planes, check-ins y fotos                                                       |
| Profesional   | Deja de ver a sus clientes (ya no hay motivo para que lea sus datos de salud) y sus invitaciones no valen. Sus clientes no notan nada       |

El corte está en las funciones de las que sale toda lectura del profesional (`my_client_ids`, `is_pro_of`, `my_photo_client_ids`, `get_dashboard`), no en cada tabla.

**2. En la app, una zona aparte.** Quien lo ha pedido solo llega a `/account-deletion`: cuándo se borra, cancelarlo o cerrar la sesión. Es una zona más de `resolveAccess` (`leaving`). El
cliente conserva ahí la sincronización: lo que registró sin red antes de pedirlo termina de llegar, por si cancela.

**3. Doble confirmación**: una casilla («Entiendo que después de esos 14 días no se puede recuperar nada») y el aviso del sistema. La pantalla explica qué pasa ya y qué pasa a los 14 días,
distinto para cada rol.

**4. A los 14 días se borra el usuario de Auth, y todo cuelga de él.** Un job cada hora llama a la Edge Function `delete-account`, que reclama las cuentas vencidas y, una a una, vacía sus archivos
de Storage (en todos los buckets) y **solo si no queda ninguno** borra el usuario. Hace falta una función porque Storage no se puede borrar por SQL. Una cuenta que falla se repite a los 15
minutos y no frena a las demás. Reclamada una cuenta, ya no se puede cancelar (`deletion_started`): sus fotos quizá ya no estén.

**5. La función no admite parámetros.** A quién borrar lo dice solo la base. Con el secreto robado, lo peor que se consigue es adelantar unos minutos un borrado que ya tocaba.

**6. El historial del cliente sobrevive a su profesional** (plan §4.7). Al borrarse un profesional, los planes que sus clientes recibieron quedan archivados y sin dueño (`plans.professional_id` nulo),
con sus alimentos y ejercicios, que ya eran copias. Los borradores y las plantillas se van con él, y también los check-ins sin responder. Va en un trigger y no en la función para que valga
igual al borrar un usuario desde el panel de Supabase.

## Consecuencias y límites

- **Hasta desplegar la función nadie se borra**: la cuenta sigue en pausa. El job lo delata: `last_failed` de `private.job_runs` cuenta las que llevan más de un día vencidas. Pasos en
  `docs/runbooks/delete-account.md`.
- Otro móvil con la sesión abierta se entera al volver a abrir la app. Mientras tanto un profesional ve las listas vacías, no un aviso.
- Lo que un profesional ya tenía leído de sus clientes sigue cifrado en su móvil hasta que cierre la sesión.
- Borrada la cuenta, un token de acceso ya emitido vale hasta una hora, pero no encuentra ninguna fila. Un archivo que subiera en ese rato lo barre T9.5.
- Quien no terminó el alta puede pedirlo a la base, pero la app no le enseña dónde: lo cubrirá la web (T9.8).
- No queda ninguna prueba de la solicitud ni de los consentimientos (§5.5 de la consulta legal). Las copias de seguridad del proveedor los conservan hasta que caducan.
- La asignación de cuestionario mira el vínculo y no la pausa: guarda un ajuste que en pausa no crea nada. (`review_checkin`, `archive_plan` y el job de check-ins sí la miran desde la migración 045, ADR 0096.)
- `find_invitation` y `get_dashboard` se han vuelto a crear enteras: solo cambia la condición de la pausa.

## Alternativas consideradas

| Alternativa                                              | Por qué no                                                                                                              |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Terminar los vínculos al pedirlo                         | Cancelar ya no devolvería todo como estaba                                                                              |
| Que el profesional siga viendo al cliente esos 14 días   | El cliente ha dicho que se va: el plan (§4.7) pide que el acceso se corte al instante                                   |
| Avisar a los clientes de que su profesional se va        | Contaría una decisión que aún puede deshacer. Se enteran cuando se borra: «Aún no tienes profesional»                   |
| Enseñar «Profesional eliminado» en los planes viejos     | El cliente no ve de quién es un plan archivado; el nulo basta                                                           |
| Borrar las filas tabla a tabla en la función             | La cascada ya lo hace, y una lista de tablas se queda corta con la primera tabla nueva                                  |

## Verificación

- pgTAP `049_account_deletion` (98 pruebas) y 69 mutantes SQL, todos detectados (cuatro, por pruebas de tareas anteriores). Incluye que tras borrar a un cliente no queda ninguna fila suya en ninguna
  tabla de `public`, buscándolas por sus columnas y no por una lista.
- Jest: 53 mutantes de la app y de la función, todos detectados. `index_test.ts` arranca la función de verdad contra un servidor falso; en esta máquina se ha ejecutado con un sustituto de Deno, y con
  Deno lo ejecuta el CI.
- Contra el Supabase local, con la función real y las cuentas de la semilla: pedir → el profesional deja de verlo → cancelar → vuelve a verlo → pedir → vencer → no quedan usuario, perfil ni archivos, y
  no se puede volver a entrar.
