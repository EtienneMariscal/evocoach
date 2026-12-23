# 0077 · Aviso diario al profesional por cada cliente inactivo

- **Estado**: Aceptada.
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T8.8 («Job de inactividad → notificación al profesional», aceptación: «Una alerta por cliente y día (dedupe)»). Una migración (033), sin
  dependencias, sin módulos nativos y sin cambios en la app. **No está aplicada a staging.**

## Contexto

El Panel ya marca a los clientes inactivos (ADR 0070) con el umbral de cada profesional (ADR 0072), pero solo se entera quien lo abre. `client_inactive` existe como tipo de
aviso desde la 001 y `send-push` tiene su texto (ADR 0076): faltaba quién lo encola.

## Decisión

**1. «Inactivo» significa lo mismo que en el Panel.** Días de calendario en la zona del CLIENTE desde su última actividad (o desde que empezó el vínculo), mayor o igual que el
umbral del PROFESIONAL. La condición está repetida en `private.enqueue_inactivity_alerts` y no compartida con `private.get_dashboard`, que además ordena y cuenta check-ins;
`044_inactivity_alerts` compara las dos con los mismos clientes, así que no pueden separarse sin que falle.

**2. Un aviso por cliente y día**, con `dedupe_key = 'client_inactive:<cliente>:<fecha>'` y el índice único de la 012. La fecha es la del profesional, que es quien lo recibe.
Mientras el cliente siga inactivo, el aviso se repite cada día.

**3. Desde las 09:00 locales del profesional.** El job corre cada 15 minutos (10, 25, 40 y 55: justo después del que recalcula `client_activity`) y encola en la primera pasada desde
esa hora. Si una pasada falla, la siguiente lo recupera.

**4. Sin aviso** si la cuenta del cliente o la del profesional está marcada como borrada. El Panel aún enseña a un cliente en ese estado (T9.4); avisar de él cada día no tendría sentido.

**5. El aviso solo lleva `{client_id}`**, que no sale hacia Expo ni Google: el texto es fijo («Revisa tu panel. Un cliente lleva días sin actividad.»), sin nombre ni días.

**6. Una sola sentencia, sin bloque por fila.** El job de check-ins (ADR 0065) aísla cada cliente porque crea filas que pueden chocar con otras reglas. Aquí solo hay un `insert …
select … on conflict do nothing` de valores que las propias tablas ya garantizan; un fallo se ve en `cron.job_run_details` y no deja nada a medias.

## Opciones descartadas

- **Un resumen al día** («tienes 4 clientes inactivos»): menos ruido, pero no es lo que pide el plan, y no permite abrir la ficha del cliente desde el aviso (T8.11).
- **Un aviso por racha de inactividad** en vez de por día: bastaría con poner en la clave la fecha de la última actividad. Es la alternativa si el aviso diario resulta pesado.
- **Encolar al recalcular `client_activity`** (ADR 0069): la inactividad aparece porque pasa el tiempo, no porque cambie una fila.

## Límites

- Ruido: un profesional con 20 clientes inactivos recibe 20 avisos cada mañana. Podrá apagar este tipo con las preferencias (T8.9).
- Un profesional sin ningún dispositivo registrado acumula una fila por cliente y día, que se cancela a las 24 h. La purga es de T9.9.
- Nada llega a un móvil hasta que `send-push` esté desplegada (guía `docs/runbooks/push-android.md`).

## Pruebas

- pgTAP `044_inactivity_alerts` (36): permisos y programación; umbral, zonas horarias, vínculos terminados y pendientes, cuentas borradas; igualdad con el Panel; una vez por día; hora y
  fecha del profesional; latido; y que `claim_push_messages` los reclama.
- Mutación SQL: 34 mutantes, todos muertos.
