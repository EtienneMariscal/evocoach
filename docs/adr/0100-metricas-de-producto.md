# 0100 · Métricas de producto con recuentos, en la base

- **Estado**: Aceptada
- **Fecha**: 2026-12-28
- **Tarea relacionada**: T10.6 («Alertas de Sentry + vistas SQL de métricas + eventos PostHog opt-in», aceptación: «Alerta de prueba recibida»). Esta parte: las métricas y la salud de los jobs. Migración 048. Solo
  servidor: sin cambios en la app, sin dependencias y sin cuentas nuevas.

## Contexto

El plan (§2.3) fija los objetivos de la beta: cuántos profesionales publican un plan en su primera semana, cuántos clientes registran algo en 48 horas, cuántos siguen en la cuarta semana… Todo eso ya se puede saber
con lo que hay en la base, sin mandar nada a nadie, pero no había forma de verlo. Tampoco de saber si un job ha dejado de correr sin abrir la tabla y acordarse de cada cuánto toca cada uno.

## Decisión

**1. Tres funciones en `private`, para mirarlas a mano una vez por semana** (guía: `docs/runbooks/metricas.md`): `beta_goals()` (los objetivos), `weekly_metrics()` (lo mismo semana a semana) y `job_health()` (los
jobs). Se ejecutan en el editor SQL de Supabase. Ningún rol de la API puede llamarlas: no hay pantalla, ni hace falta con 25 clientes.

**2. Solo recuentos.** Ni ids, ni nombres, ni valores de salud. La adherencia media no se enseña con menos de 5 clientes, porque sería casi la de cada uno. Quien ha retirado el permiso de sus datos de salud, o está
borrando su cuenta, no cuenta en nada, tampoco en las semanas anteriores.

**3. Un nulo es «aún no se puede saber», nunca un cero.** Hay dos casos que darían una cifra falsa:

- **Plazos abiertos.** Quien llegó hace tres días todavía está a tiempo de publicar en sus 7 días. Su semana no se cuenta hasta que se cierra el plazo de todos los que llegaron en ella.
- **Check-ins antiguos.** Los que nadie contesta se borran a los 28 días (ADR 0093). En una semana más antigua solo quedan los contestados, y siempre daría el 100 %. Se cuentan las 3 o 4 semanas enteras que se conservan.

**4. Qué es estar activo.** Un cliente, si registra algo esa semana (comida, entreno, peso o medida, foto o check-in). Un profesional, si hace algo él (crear o publicar un plan, revisar un check-in, invitar) o si
registra algo uno de sus clientes: con un plan de tres meses en marcha puede no tocar nada en semanas y seguir usando la app. No se mira el registro de accesos (ADR 0092), que existe para otra cosa.

**5. Funciones y no vistas**, aunque el plan decía vistas: reciben el instante que se evalúa (`p_now`). Sin eso, las pruebas dependerían del día en que se ejecutan, que es justo lo que acaba de fallar en la 036.

**6. Los jobs salen de `cron.job`, no de una lista.** Uno nuevo aparece solo, siempre que su latido se llame como él con guiones bajos; lo exige la prueba 058.

## Lo que queda de T10.6

- **La alerta de Sentry** se crea en su panel, con la cuenta del usuario. Los pasos están en la guía.
- **Que un job parado avise solo.** `job_health()` hay que mirarla, y no sirve si se para la base entera. Sentry incluye en todos los planes un vigilante de tareas programadas que avisa por correo cuando deja de recibir
  una señal: bastaría uno, con un job que la mande solo si todos los demás están bien. Necesita un permiso expreso, porque la base llamaría a un servicio externo.
- **PostHog.** Pide una cuenta, una dependencia nueva y otro encargado del tratamiento, y estos objetivos ya salen de la base. El propio plan lo pone entre lo recortable. Se propone dejarlo para después de la beta.

## Consecuencias y límites

- **Borrar una cuenta borra también su pasado**: las semanas anteriores bajan. Es lo que pide el RGPD, y no se guarda ningún histórico aparte.
- Un registro hecho sin conexión cuenta cuando llega al servidor. Si tarda más de 48 horas, ese cliente sale como que no registró a tiempo.
- Las cuentas propias de prueba cuentan como las demás. En producción conviene no tenerlas.
- Tarda 1,5 segundos con 100 clientes y un año de comidas (110 000 registros), y 15 con diez veces más. Para mirarlo una vez por semana sobra.
- El objetivo «a 8 semanas» del plan se lee en `weekly_metrics()`; `beta_goals()` enseña la última semana completa.
