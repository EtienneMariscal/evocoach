# 0093 · Qué se borra solo y cuándo

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T9.9 («_Cron_ de retención (notificaciones, logs 12 m, exports)», aceptación: «Filas antiguas purgadas»). Migración 042. Solo servidor: sin cambios en la app.

## Contexto

El RGPD pide no guardar datos personales más tiempo del necesario. El plan (§7.4) fija los plazos, pero nada los aplicaba. Además, varios ADR dejaron para esta tarea dos cosas que crecen sin parar: los
check-ins que nadie contesta (0066, 0068 y 0070) y el historial de `pg_cron` (0065).

## Decisión

Un job diario, `retention` (04:23 UTC), borra lo que ha pasado su plazo:

| Qué                                                   | Cuánto dura                       | De dónde sale el plazo |
| ----------------------------------------------------- | --------------------------------- | ---------------------- |
| Accesos a los datos de un cliente                     | 12 meses                          | Plan                   |
| Avisos, enviados o no                                 | 90 días                           | Plan                   |
| Avisos que hablan de un cliente que ya no tiene cuenta | Hasta la siguiente pasada         | RGPD, art. 17          |
| Filas de las copias de los datos                      | 7 días desde que se pidieron      | Plan                   |
| Check-ins sin contestar                               | 28 días desde el día en que tocaban | Esta tarea             |
| Registro de Auth en la base (migración 043, ADR 0094) | 90 días; sin cuenta, la siguiente pasada | Como los avisos |
| Historial de `pg_cron`                                | 7 días                            | Documentación de Supabase |

**Los check-ins sin contestar caducan a los 28 días.** Tras contestar el último, la app enseña el anterior, y así hasta vaciarlos: a quien lleva tres meses sin contestar le pediría doce. Están vacíos,
así que no se pierde ninguna respuesta. El Panel sigue marcando a ese cliente, con un máximo de cuatro o cinco.

**Lo que no caduca.** Los datos de salud, los consentimientos y los vínculos duran lo que la cuenta y se borran con ella (ADR 0084). Un check-in contestado no se borra nunca.

**Todo en una sentencia.** Si falla un borrado, no se borra nada, el latido de `private.job_runs` no avanza y el error queda en `cron.job_run_details`. Es preferible a que una parte deje de borrarse sin
que nadie lo note.

## Consecuencias y límites

- Un cliente que conteste un check-in sin red y no se conecte hasta que ese check-in haya cumplido 28 días no podrá enviarlo: lo verá en «Pendiente de sincronizar» como rechazado, y sus respuestas no
  llegarán. Para uno contestado en su semana hacen falta más de tres semanas sin conexión.
- Al borrar la fila de una copia no queda ningún archivo suelto: el barrido de Storage (ADR 0085) también recoge los que no tienen fila.
- Las copias de seguridad de Supabase conservan lo borrado hasta que caducan. Hay que decirlo en la política de privacidad (T9.1).
- Un dispositivo dado de baja (`push_tokens`) se queda hasta que se borra la cuenta: el plan no le pone plazo.
- Cambiar un plazo es una migración que reemplaza `private.purge_expired_data`.

## Alternativas consideradas

| Alternativa                                   | Por qué no                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| Marcar los check-ins como caducados           | Un estado nuevo en la base, la cola y las pantallas, para filas vacías      |
| Esconder los antiguos en la app               | Seguirían contando en el Panel                                             |
| Un job por tabla                              | Seis latidos que vigilar para lo que tarda milisegundos                    |
| Borrar los avisos del cliente al borrar su cuenta | Otra función que tocar en el borrado; un día de margen basta               |
| Índices para cada borrado                     | Cuestan en cada escritura; sin ellos, una pasada con 400 000 filas tarda 0,1 s |
