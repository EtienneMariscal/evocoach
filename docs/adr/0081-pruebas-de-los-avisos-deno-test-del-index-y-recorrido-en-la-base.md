# 0081 · Pruebas de los avisos: `deno test` del `index.ts` y un recorrido en la base

- **Estado**: Aceptada
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T8.12 («Tests: Deno `send-push`, pgTAP del panel, prueba manual de push», aceptación: «Todo verde»). Solo pruebas, CI y documentación: sin migración, dependencias
  ni cambios en la app.

## Contexto

Cada pieza de M8 llegó con sus pruebas: el panel (039 y 040), los dispositivos (042), la cola (043), la inactividad (044), las preferencias (045) y la lógica de `send-push` en Jest. Quedaban tres
huecos:

- **El `index.ts` de `send-push` no lo ejecutaba nadie.** Es quien elige la clave de la base, nombra las cuatro funciones de la cola y sus argumentos y da el token de acceso a Expo. Un nombre mal escrito
  pasaba `deno check` (`rpc` recibe un texto) y se habría visto en producción, como avisos que no salen.
- **Nada comprobaba las piezas juntas**: que quien encola escribe lo que la cola reclama, que manda la preferencia que guarda la persona o que el aviso de inactividad y el panel hablan del mismo cliente.
- **La prueba en el móvil no estaba escrita**, y no puede hacerse aún: faltan la build, la clave de FCM y desplegar la función (T8.6).

## Decisión

**1. `deno test` en el CI, solo para el `index.ts`.** `supabase/functions/send-push/index_test.ts` arranca la función en un proceso aparte, con sus variables, y le pone delante un servidor que hace de base de
datos y de Expo. Comprueba las seis llamadas en orden con sus argumentos, qué clave va a cada sitio, que un fallo de la base no deja nada de su mensaje en los registros y que sin el secreto no se toca nada.
La lógica sigue en Jest (ADR 0060). Una función nueva se prueba igual: basta con darle un `index_test.ts`.

- Solo tiene permiso de red hacia la propia máquina: si algo apuntara al Expo de verdad, la prueba fallaría en lugar de enviar.
- Los datos y argumentos de la base falsa llevan los tipos generados: si una migración cambia una de esas funciones, la prueba deja de compilar.
- No añade dependencias: `Deno.test` y `node:assert`.

**2. Un recorrido en pgTAP, `046_notice_journey`**, como los de M7 (ADR 0068): activar avisos y preferencias → check-in con horas silenciosas → recibos → inactividad, con el panel al lado → responder y
revisar → publicar un plan con un dispositivo muerto → cerrar sesión y prestar el móvil a otra cuenta. No repite las reglas de cada pieza, que siguen en su fichero. El calendario va respecto a hoy porque publicar,
responder y registrar un dispositivo usan el reloj de verdad.

**3. La prueba manual es una lista en `docs/runbooks/push-android.md` §6**: veinte pasos con lo que tiene que pasar en cada uno, incluida la duda abierta del ADR 0080 (si el sistema repite la pulsación al
volver desde «recientes»).

## Alternativas descartadas

- **Probar el `index.ts` en Jest** sustituyendo `Deno` y los imports `npm:`. Probaría el sustituto, no la función.
- **Levantar el runtime de Supabase en el CI** con la base y la función de verdad. Es lo más fiel, pero suma minutos a cada PR y la base ya está cubierta por el recorrido.
- **Mover a Deno las pruebas de la lógica.** Van más rápido y se ejecutan en cualquier máquina donde están.

## Consecuencias y límites

- **Deno no está instalado en la máquina de desarrollo**, así que `index_test.ts` se ejecuta en el CI (job `edge-check`). Quien lo tenga: el comando está en `.github/workflows/ci.yml`.
- La prueba usa el puerto 8000, que es donde escucha `Deno.serve` sin opciones: en local, no a la vez que otra cosa en él.
- La dirección real de Expo solo se comprueba en la prueba manual; en la automática la petición va al servidor falso.
- El `index.ts` de `photo-access` sigue sin prueba propia en Deno: solo pasa `deno check` y `deno lint`.
- **M8 no está cerrada**: falta hacer la prueba manual, que espera a la build.

## Verificación

Con mutaciones: 25 en el `index.ts` (todas detectadas) y 38 en las funciones de la base contra el recorrido (34 detectadas; las otras 4, por la prueba de su pieza).
