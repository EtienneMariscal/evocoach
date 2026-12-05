# 0045 · «Hoy» del cliente: la dieta vigente y el día que toca

- **Estado**: Aceptada
- **Fecha**: 2026-12-05
- **Tarea relacionada**: T5.1 (plan §13, M5: «Repos del plan activo + pantalla **Hoy** (comidas con macros)»; aceptación: «Cliente ve solo
  su plan publicado»). Sin migración.

## Contexto

La pestaña «Hoy» del cliente era un marcador (T2.8) con la tarjeta «Tu profesional» (T3.3). El profesional ya monta y publica planes
(T4.8–T4.17) y la RLS de la migración 005 ya dice qué lee el cliente: los planes con `client_id` suyo, que no son borrador y tienen
`published_at` —**también los archivados**, que son su histórico—, y todo lo que cuelga de ellos. Los ítems de la dieta llevan la COPIA
del nombre y de los macros (T4.9), así que el cliente no necesita leer `foods`. Faltaba decidir qué día de la dieta toca hoy: `plan_days`
tiene `weekdays` (opcional), pero el constructor del profesional no lo fija; `plans.starts_on` sí lo fija «Asignar plantilla» (T4.16).

## Decisión

1. **Feature `today`** (`domain` → `data` → `hooks` → `ui`, ADR del plan §3.3). Sustituye al marcador: la ruta `/client` importa
   `TodayScreen`, que conserva `MyProfessionalCard` (de `features/links`) encima de las comidas.
2. **Una consulta, la dieta ACTIVA del propio cliente**: `plans` con `client_id = yo`, `kind = diet`, `status = active` y los días, comidas
   y alimentos embebidos. El filtro de estado es explícito porque la RLS también deja leer los archivados; y los de cliente y tipo,
   para que la consulta no dependa de lo que la RLS deje ver. La base garantiza una sola dieta activa por cliente (índice único
   parcial). Se piden solo las columnas que se enseñan (ni `updated_at`: el cliente no edita). Tipos propios y más pequeños que los del
   constructor del profesional.
3. **Los macros son los de la base**: la app no calcula nada, solo suma con `mealTotals` y `dayTotals` (dominio de `plans`, exportados por
   su `index.ts`) y pinta con `MacroLine`, el mismo componente del constructor (kcal enteras, gramos con un decimal, fibra «incompleta» o
   «sin datos»), con los mismos textos de `plans`.
4. **Qué día toca** (`todayView`, dominio puro; «hoy» es la fecha `local_date` del DISPOSITIVO, `toLocalDate`):
   1. sin plan vigente → `none`; con plan sin días → `empty`;
   2. si `starts_on` es posterior a hoy → `not-started` (se dice cuándo empieza y no se enseñan comidas);
   3. si algún día tiene `weekdays`, manda ese criterio: toca el primer día cuyo `weekdays` incluya el día de la semana de hoy (1 = lunes
      … 7 = domingo, como la base) y, si ninguno lo incluye, `rest` (un día sin `weekdays` no toca nunca en ese caso);
   4. si ninguno los tiene, los días ROTAN: el primero toca el día de inicio (o, sin él, el día en que se publicó, en hora del
      dispositivo), el segundo al siguiente y vuelta a empezar al acabar la lista. Un plan de un solo día es la misma dieta todos los
      días, que es lo que hará casi todo el mundo hasta que el constructor permita fijar `weekdays`.
5. **Estados de la pantalla**: cargando (con región viva), error con «Reintentar» (texto de `errors:<código>`, nunca el mensaje del
   servidor; sin red, `network` y la consulta sigue sola al volver), sin dieta, dieta sin comidas, aún sin empezar, día libre y el día.
6. **Refresco**: la clave es `['today', cuenta, 'active-diet']` (ADR 0023) y, como las pestañas siguen montadas al cambiar de una a
   otra, la pestaña vuelve a leer al recuperar el foco (`useFocusEffect` + `invalidateQueries` sin reiniciar una lectura en curso).
   Es lo único que la mantiene al día hasta T6.8 (invalidación por `plan.version` y snapshot sin conexión). El día de hoy
   (`useLocalToday`) se recalcula también al recuperar el foco y al volver la app a primer plano: una app que pasó la noche en segundo
   plano sigue viva con la pantalla montada y, si la dieta no ha cambiado, nada la volvería a pintar con el día nuevo.
7. **Utilidades de fecha nuevas** en `core/utils/local-date.ts` (puras, sin zona horaria en la aritmética): `toLocalDate`,
   `daysBetween`, `isoWeekday` y `localDateToDate` (el mediodía local de un día, para enseñar `starts_on` con `formatLongDate` sin
   que `new Date('2026-12-07')`, medianoche UTC, lo mueva al día anterior).

## Consecuencias y límites

- Es solo lectura: marcar una comida como hecha es T5.2, el entreno del día es T5.3, la vista semanal y la adherencia, T5.9 y no se
  leen los objetivos diarios del plan. No hay todavía nada sin conexión (T6.7): sin red y sin datos previos sale el error de red.
- **La rotación depende del orden de los días**: si el profesional reordena los días de un plan que ya está vigente, cambia el que toca
  hoy. Y se cuenta desde la fecha de inicio o de publicación, no desde el último cambio.
- **`ends_on` se ignora**: una dieta pasada de su fecha de fin se sigue enseñando hasta que el profesional publique otra.
- **No hay temporizador de medianoche**: si el cliente está mirando la pantalla justo al cambiar de día, no cambia hasta que vuelve a
  entrar en ella o a la app (Android no garantiza los temporizadores en segundo plano y es el caso raro).
- **La zona horaria es la del dispositivo**: viajar a otra cambia «hoy» y, si no hay fecha de inicio, el día contado desde la publicación.
- No se ha probado en un móvil (fuente grande, TalkBack) ni contra el PostgREST de staging. Que el cliente solo lee lo publicado lo
  prueban pgTAP (RLS de la 005/006 y el recorrido de T4.18) y, aquí, el repositorio (pide solo el activo, de dieta y suyo) y la
  pantalla con el repositorio simulado.
