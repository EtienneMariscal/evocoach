# 0079 · Recordatorios del cliente: avisos locales que se repiten y siguen al plan

- **Estado**: Aceptada.
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T8.10 («Recordatorios locales del cliente (comida/entreno/peso/check-in) desde el plan, sin conexión», aceptación: «Suenan en modo avión»). Sin migración, sin
  dependencias ni módulos nativos nuevos (usa `expo-notifications`, de T8.5). **No probado en un móvil**: hace falta una build que ya incluya ese módulo.

## Contexto

La tabla `reminders` (migración 012) existe desde M1 sin nadie que la use: tipo (`meal`, `workout`, `weight`, `checkin`), hora local, días de la semana (`null` = todos) y activado, cada fila
de su dueño bajo RLS. Los avisos push (T8.7) dependen del servidor, de Firebase y de la conexión; un recordatorio de «entrena a las 18:30» tiene que sonar también en modo avión, así que lo
programa el propio móvil.

Lo que hace `expo-notifications` 58.1 en Android, de su documentación y del código del módulo instalado: programar con un identificador que ya existe lo **sustituye**; los avisos programados
vuelven tras reiniciar el móvil y tras actualizar la app, pero **no** tras «Forzar detención» (y siguen apareciendo como programados aunque no vayan a sonar); sin el permiso de alarmas exactas
la hora es aproximada; con la app abierta el aviso también se enseña, porque la app no fija un `NotificationHandler`.

## Decisión

**1. Avisos que se REPITEN (diarios o semanales), no una lista de fechas.** Los repite el sistema: siguen sonando aunque la app no se abra en semanas y sin conexión. Una lista de fechas
concretas (los próximos 14 días) se acabaría justo para quien deja de abrir la app, que es a quien más le sirve.

**2. Los días los pone el plan.** Un recordatorio suena los días **elegidos en que además toca algo** (`soundingDays`), con las reglas de «Hoy» (ADR 0045 y 0049): comida, los días en que la
dieta activa tiene comidas; entreno, los días en que la rutina activa tiene ejercicios; check-in, el día que puso el profesional (`client_links.checkin_weekday`; no se elige); peso, los
elegidos, porque no depende del plan. Un plan sin días de la semana fijados puede tocar cualquier día. Si el profesional cambia el plan o el día del check-in, los días cambian al volver a la app. La lista
enseña los días en que **de verdad** sonará, y si no es ninguno dice por qué.

**3. Se programan TODOS en cada arranque y después solo si cambian.** Es la única forma de recuperarlos tras «Forzar detención». `applyReminders` guarda en memoria lo programado en este
arranque; se vuelve a intentar en cada vuelta a primer plano. Las operaciones van de una en una (`enqueue`): lo que se quita al cerrar la sesión se quita después de lo que se estuviera
programando. Dos recordatorios del mismo tipo a la misma hora se juntan, y siete días son un solo aviso diario.

**4. Sin datos, no se toca nada.** Mientras falte la lista, el plan o el permiso, lo que ya estaba programado sigue sonando: una lectura fallida no apaga los recordatorios. Los tres datos
salen de consultas que ya guarda la caché cifrada (T6.7), así que con la app abierta sin conexión también se programan.

**5. Son de la cuenta y suenan en el móvil donde está abierta.** `AppNavigator` los quita en cuanto la app sale de la zona del cliente (sin sesión, alta sin completar o profesional): no deben
sonarle a la siguiente persona. Durante la carga no se quitan.

**6. Textos genéricos.** Se ven con el móvil bloqueado: «Recordatorio de comida · Abre evocoach para ver lo que te toca hoy.», sin el plan, el peso ni el nombre del profesional.

**7. Canal propio (`reminders`) y sin alarmas exactas.** El canal permite silenciarlos desde los ajustes del móvil sin perder los avisos del profesional. El permiso de alarmas exactas exige una
declaración en Google Play y aquí unos minutos de diferencia no importan. _Corregido: el margen es de hasta una hora (ADR 0103)._

**8. Máximo de 10 recordatorios.** Es un límite de la app, no de la base. Diez a siete días distintos no llegan a los 64 avisos programados que admite iOS (dato que conozco pero que no he
encontrado en la documentación de Expo; se comprueba en M12).

**9. Crear, cambiar y borrar es en línea.** Consultas directas bajo RLS, sin outbox: son ajustes, no registros, y sonar no depende de ello. Un fallo conserva lo escrito y ofrece «Reintentar».

**10. El permiso se pide también en esta pantalla.** Amplía el punto 3 del ADR 0074: sigue siendo en contexto (al pulsar «Activar avisos»), nunca al arrancar. Sin permiso los recordatorios se
guardan igual y la pantalla avisa de que no sonarán.

## Dónde está

`src/features/reminders` (no dentro de `notifications`: `sync` importa `notifications` y esta feature necesita `today` y `workouts`; habría un ciclo) y `core/notifications/reminder-device.ts`,
el segundo fichero que puede importar `expo-notifications` (regla `notifications-native-only-here`). Rutas `/client/reminders`, `/client/reminders/new` y `/client/reminders/[id]`; se entra desde
la tarjeta «Recordatorios» de los ajustes del cliente.

## Consecuencias y límites

- Un plan con fecha de inicio futura no suena hasta que se abre la app ese día o después.
- Suena aunque ya se haya marcado la comida o el entreno: el móvil no puede consultarlo sin abrir la app.
- Las horas silenciosas de T8.9 no se aplican: las decide el servidor para sus avisos, y aquí la hora la elige la persona.
- Tras cambiar de zona horaria, el siguiente aviso puede salir a la hora antigua hasta que se vuelve a abrir la app.
- Un plan nuevo cambia los días cuando la app lo lee, no antes.
- Un ahorro de batería agresivo (Xiaomi, por ejemplo) puede retrasarlos o impedirlos: hay que verlo en el móvil.
- Pulsar el aviso abre la pantalla de lo que recuerda desde T8.11 (ADR 0080).

## Verificación

Pruebas del dominio, del repositorio, del adaptador y de la pantalla con la navegación real, con mutaciones; y las consultas contra el PostgREST local con dos cuentas de la semilla. Que
suenen en modo avión **no está comprobado**: es una prueba manual en el móvil, pendiente de la próxima build.
