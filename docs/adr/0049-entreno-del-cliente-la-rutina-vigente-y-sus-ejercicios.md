# 0049 · Entreno del cliente: la rutina vigente, el día y la ficha de cada ejercicio

- **Estado**: Aceptada
- **Fecha**: 2026-12-07
- **Tarea relacionada**: T5.3 (plan §13, M5: «Pantalla de entreno del día + detalle de ejercicio»; aceptación: «Muestra
  series/reps/descanso/notas»). Sin migración.

## Contexto

«Hoy» del cliente ya enseña su dieta vigente (T5.1, ADR 0045). La rutina cuelga del mismo modelo (`plans` con `kind = routine`, `plan_days`,
`routine_exercises`) y la RLS de la migración 005 ya deja leerla al cliente en las mismas condiciones que la dieta: planes suyos que no son
borrador y tienen `published_at` —**también los archivados**— y todo lo que cuelga de ellos. Cada fila de la rutina lleva la COPIA del nombre
del ejercicio (T4.12), pero la ficha del catálogo (grupo muscular, material, instrucciones, vídeo) solo está en `exercises`, que el cliente
puede leer si el ejercicio es del catálogo global o está en un plan suyo que no es borrador (`exercises_select_plan_client`).

Dos cosas distinguen la rutina de la dieta:

- **Los días de una rutina no son días del calendario.** Una dieta de tres días puede rotar (ADR 0045), pero una rutina de tres días se
  entrena tres veces por semana, no cada día. Y hoy **ningún flujo fija `plan_days.weekdays`** (ni el constructor del profesional ni la
  copia de plantillas lo escriben), así que lo habitual es que ningún día tenga día de la semana.
- **No todos los clientes entrenan con su profesional**: un cliente de una nutricionista nunca tendrá rutina.

## Decisión

1. **Feature `workouts`** (`domain` → `data` → `hooks` → `ui`), separada de `today`: las sesiones de entreno y su resumen (T5.4 y T5.5)
   crecerán aquí. `today` solo pinta `TodayWorkout` (de `workouts`, por su `index.ts`) debajo de la dieta; `workouts` no importa de `today`.
2. **Una consulta, la rutina ACTIVA del propio cliente** (`routineRepository.activeRoutine`): `plans` con `client_id = yo`, `kind = routine`,
   `status = active`, con los días y ejercicios embebidos y, embebida también, la ficha del catálogo
   (`exercises(muscle_group, equipment, instructions, video_url)`). Los filtros son explícitos por lo mismo que en la dieta: la RLS también
   deja leer los archivados. Los días y ejercicios salen por `position`. Un ejercicio borrado del catálogo (`exercise_id` pasa a nulo)
   o que la RLS no deja leer llega con `info = null` y se enseña solo con lo que lleva la rutina.
3. **Qué día toca** (`workoutView`, dominio puro; «hoy» es la fecha del dispositivo):
   1. sin rutina vigente → `none` (la pantalla **no enseña nada**: «Todavía no tienes dieta» ya dice que no hay plan, y una tarjeta de
      «sin rutina» sería ruido para quien no entrena con su profesional); sin días → `empty`; con `starts_on` futura → `not-started`;
   2. si algún día tiene `weekdays`, manda ese criterio: toca el primer día cuyo `weekdays` incluya el día de la semana de hoy (una tarjeta
      que abre el día) y, si ninguno lo incluye, `rest`: se dice y **se dejan abrir los demás días** (se puede entrenar otro día; el
      registro de T5.4 llevará la fecha real);
   3. si ninguno los tiene (lo habitual hoy), **no hay rotación**: son sesiones y la persona elige (`choose`): se enseña la lista de días.
4. **Pantallas** (rutas dentro de `src/app/client/`, ADR 0017): `workout/[dayId]` (el id del DÍA, `plan_days.id`) enseña los ejercicios por
   orden con series, repeticiones, descanso, RPE y nota, y `workout/exercise/[id]` (el id de la fila de la rutina, `routine_exercises.id`,
   único) la ficha: lo que toca hacer, la nota del profesional y, si el cliente puede leerlo, grupo, material, instrucciones y el botón
   del vídeo. La ruta del ejercicio no cuelga del día: el id ya es único y T5.4 añade `workout/session/[logId]` bajo el mismo prefijo.
   Las dos leen de LA MISMA consulta que «Hoy» (la caché ya la tiene si se llega desde ahí); si lo pedido ya no está en la rutina (el
   profesional publicó otra versión) se dice y se ofrece «Volver a Hoy».
5. **Claves y refresco**: `['workouts', cuenta, 'active-routine']` (ADR 0023). «Hoy» vuelve a leerla al recuperar el foco, sin reiniciar una
   lectura en curso, como la dieta (T5.1); el prefetch de T6.8 la relee cuando cambia su versión, pero solo al abrir la app, volver a primer plano o volver la red: con la app abierta, esto sigue siendo lo que la mantiene al día. Mientras lee se dice «Cargando tu entreno…» y
   un fallo enseña el texto de su código con «Reintentar» (también sin red: la consulta en pausa sigue sola al volver, ADR 0023).
6. **El vídeo** se abre fuera de la app con `Linking.openURL` (módulo de React Native, sin dependencia nueva) y solo si es `https://` sin
   espacios ni barras invertidas (`safeVideoUrl`, que el repositorio aplica al leer: la base ya lo exige con `exercises_video_url_https`,
   aquí se repite antes de abrir un enlace). Si no se puede abrir, aviso con el texto del error `unknown` (nunca el del sistema).
7. **Textos**: los de series/repeticiones/descanso/RPE son los del constructor del profesional (`plans:builder.routine.*`) y el nombre
   «Día N», el de `plans:builder.days.defaultName`; el resto, un espacio nuevo `workouts`.
8. **pgTAP** (`025_client_reads_routine.test.sql`): la misma consulta de la app como SQL, bajo RLS: borrador (nada), publicada (ficha del
   ejercicio propio del profesional y del catálogo), otro cliente u otro profesional (nada), ejercicio borrado (nombre sin ficha) y archivada
   (el histórico se lee, la consulta de la app —solo la activa— no la trae).

## Consecuencias y límites

- Es solo lectura: registrar series, el temporizador de descanso y el resumen son T5.4 y T5.5.
- **Mientras ningún flujo fije `weekdays`, la tarjeta «Tu entreno de hoy» no sale**: el cliente ve la lista de días de su rutina. Es el
  comportamiento intencionado (no hay un «día de hoy» que adivinar), pero un profesional que quiera «lunes = empuje» no puede decírselo
  aún al cliente: queda para cuando el constructor permita fijar los días de la semana.
- `ends_on` se ignora, como en la dieta: una rutina pasada de su fecha de fin se sigue enseñando hasta que el profesional publique otra.
- No hay nada sin conexión (T6.7): sin red y sin datos previos sale el error de red.
- Cuando sí toca un día, «Hoy» enseña solo ese: los demás días de la rutina no se ofrecen ese día (la lista de días solo sale en `rest` y
  en `choose`). Si dos días comparten día de la semana, toca el primero y el otro no se puede abrir ese día. Es un caso que hoy no se da
  (nada fija `weekdays`) y se revisará con el constructor.
- No se ha probado en un móvil (fuente grande, TalkBack, abrir el vídeo en el navegador real) ni contra el PostgREST de staging: el embebido
  `exercises(...)` a uno es el estándar de la librería y su SQL equivalente está en pgTAP.
