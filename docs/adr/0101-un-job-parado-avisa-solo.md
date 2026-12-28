# 0101 · Un job parado avisa solo

- **Estado**: Aceptada
- **Fecha**: 2026-12-28
- **Tarea relacionada**: T10.6, en lo que pide el plan §12: «_Cron_: alerta si falta un latido esperado», por correo. Migración 049. Solo servidor: sin cambios en la app y sin dependencias.

## Contexto

Siete jobs de `pg_cron` hacen el trabajo que nadie ve: crean los check-ins, mandan los avisos, borran las cuentas y lo que caduca. Si uno se para, la app sigue funcionando y no se nota hasta que un cliente pregunta
por su check-in. `private.job_health()` (ADR 0100) lo dice, pero hay que acordarse de mirarla. Y si se para la base entera, no puede decir nada.

## Decisión

**1. Una señal cada hora a un vigilante de Sentry** (_Cron Monitor_). El job `heartbeat` mira si los demás van bien y manda «bien» o «mal». Sentry avisa por correo si llega un «mal» o **si no llega nada**, que es lo que
cubre una base caída o en pausa. Un aviso mandado por la propia base no podría hacerlo.

**2. Un solo vigilante para todos.** Es lo que incluye el plan gratuito de Sentry; uno por job costaría dinero. El correo dice que algo va mal, y `job_health()` dice qué. Staging y producción lo comparten como dos
entornos distintos.

**3. No hay nada que crear en Sentry.** La primera señal crea el vigilante y cada una lleva su configuración, que así vive en el repositorio. El correo sale por la alerta de errores del proyecto, que ya avisa de todo.

**4. Avisa a la segunda.** Una sola señal mala o perdida puede ser un tropiezo de la red. Con dos seguidas, una parada total se sabe en unas dos horas y la de un job suelto, en unas cuatro (uno diario, al día siguiente). Basta: ninguno es más urgente.

**5. No sale ningún dato.** Solo «bien» o «mal» y el nombre del entorno; ni siquiera qué job es. Se acepta únicamente un DSN de la región UE, como en la app (ADR 0021).

**6. Apagado hasta configurarlo.** Sin `sentry_dsn` y `sentry_environment` en Vault no llama a nadie. Es lo que pasa en local y en el CI, donde `job_health()` enseña `heartbeat` como `failing`.

Además se corrige `job_health()`: un job que falla desde el primer día no llega a dejar latido y salía como `never`, igual que uno recién creado. Ahora sale como `late`.

## Consecuencias y límites

- **No ve si falla una Edge Function.** `send-push`, `delete-account` y `purge-orphans` se llaman sin esperar respuesta, así que su job queda como hecho. Solo `delete-account` acaba saliendo como `failing`, cuando una
  cuenta lleva más de un día vencida.
- Cualquiera que saque el DSN de la app, donde es público, podría mandar señales falsas. Lo peor que consigue es un correo de más o retrasar uno.
- Mientras algo siga mal no hay más correos: Sentry avisa al empezar, no cada hora. Tras 14 días lo recuerda, y tras 28 silencia el vigilante.
- Supabase pausa los proyectos gratuitos sin uso. Si pasa con staging, llegará el correo.
- **Activo en staging desde el 28 de diciembre de 2026** y probado contra Sentry: aceptó las señales y el correo de prueba llegó. En producción hay que activarlo (`docs/runbooks/metricas.md` §5).
