# 0051 · Adherencia: definición provisional y dominio puro

- **Estado**: Aceptada. La regla de las rutinas sin días de la semana (más abajo) fue sustituida por la cuota semanal de la [ADR 0056](0056-vista-semanal-del-plan-y-cuota-semanal-de-entrenos.md).
- **Fecha**: 2026-12-07
- **Tarea relacionada**: T5.11 (plan §13, M5: «Dominio de adherencia + tests»; definición: «(comidas+entrenos hechos)/(planificados) en el
  periodo, sobre la estructura del plan activo **[S]**»). Sin migración y sin pantalla: es solo la cuenta, con sus pruebas.

## Contexto

Tres tareas necesitan la MISMA cifra: la vista semanal del cliente (T5.9), el panel del profesional con su «adherencia a 7 días» (T8.1,
que la calculará también en SQL para `client_activity`) y las alertas de inactividad (T8.8). Si cada una la define a su manera, el
cliente verá un 80 % y el profesional un 60 %. El plan la dejó como suposición [S]; hay que fijarla antes de que haya tres copias, y
con pruebas que sirvan de contrato para la versión SQL de T8.1.

Lo que ya existe: los registros que escribe el cliente (`meal_completions` con `done`/`skipped` por comida y día, T5.2; `workout_logs`
con `completed`/`in_progress`/`skipped` por día, T5.4–T5.5) y la regla de «qué día del plan toca hoy» (ADR 0045, «Hoy»). Lo que
falta es contar sobre un RANGO de días y no solo sobre hoy.

## Decisión

1. **Feature `adherence`, solo `domain/`** (TypeScript puro, nada de React, Supabase ni i18n) y su `index.ts`. Sin repositorio ni hooks:
   quien la use (T5.9, T8.x) lee los registros y los planes y se los pasa. Así la cuenta se prueba sin red y T8.1 puede copiarla.
2. **Definición** (`computeAdherence`, PROVISIONAL [S]):

   > adherencia = (comidas hechas + entrenos hechos) / (comidas planificadas + entrenos planificados), en el periodo, sobre la
   > estructura del plan VIGENTE.

   - **Comidas**: un día del periodo planifica las comidas del día de la dieta que toca ese día; está hecha si hay un registro `done`
     de ESA comida ESE día. `skipped` cuenta como planificada y no hecha (decir «no la he hecho» no mejora la cifra). Un registro de
     una comida que ese día no tocaba (el plan cambió) no cuenta ni suma. Un registro repetido cuenta una vez.
   - **Entrenos**: un día que toca de la rutina planifica UN entreno, sean los ejercicios que sean; está hecho si ese día hay algún
     registro `completed`. `in_progress` y `skipped` no. Entrenar un día que no tocaba no suma ni «sobra»: nunca se pasa de lo
     planificado.
   - **Una rutina sin días de la semana no planifica entrenos** (*sustituido por la ADR 0056: planifica una cuota semanal*). En ella las sesiones no tienen día (ADR 0049, `choose`: «una rutina
     de tres días se entrena tres veces por semana») y rotarlas contaría un entreno CADA día: quien entrena tres veces por semana
     como se le pidió saldría con un 43 %. Basta con que UN día de la rutina fije `weekdays` para que manden los días de la semana.
     Como el constructor del profesional aún no los fija, hoy los entrenos casi no entran en la cifra: es lo honesto hasta que haya
     una CUOTA SEMANAL (tantos entrenos por semana como días tiene la rutina), que es un cambio de definición pendiente de decidir.
   - **Sin nada planificado → `null`**, no 0 %: «sin datos» y «no ha hecho nada» no se parecen. `percent` es el entero (0–100, la
     mitad hacia arriba: 12,5 → 13, con `Math.round`; el cociente de dos enteros pequeños no cae a un error de coma flotante justo en el .5); `ratio` es el cociente exacto.
   - **Días que cuentan**: los del periodo desde que el cliente tiene el plan. Un día anterior a la publicación no está planificado
     aunque `starts_on` sea anterior (el cliente no podía cumplir lo que no conocía). Antes de `starts_on` tampoco.
3. **Qué día toca** (`scheduledDayOn`): la MISMA regla de «Hoy» para la dieta (ADR 0045), generalizada a cualquier fecha: si algún día tiene
   `weekdays`, manda el día de la semana (y si ninguno lo incluye, descanso); si no, los días rotan desde `starts_on` o, sin él, desde la
   publicación. Una sola diferencia, ya dicha: «Hoy» enseña un día de la rotación aunque la fecha sea anterior a la publicación;
   aquí ese día no está planificado. Los días llegan ordenados por `position`.
4. **Periodos** (`period.ts`): rangos de días `YYYY-MM-DD` con los dos extremos incluidos (`local_date`, sin zona horaria en la
   aritmética: `addDays` suma días de calendario a las 12:00 locales y no se mueve con el cambio de hora). `periodEndingOn(fin, n)` da
   «los últimos n días» (n de 1 a 366); `periodDates` los lista, y un rango mayor de `MAX_PERIOD_DAYS` (366) se queda con los
   últimos. Un extremo que no existe o un rango del revés es un periodo vacío.
5. **Nivel** (`adherenceLevel`): `none` (sin cifra), `high` (≥ 80 %), `medium` (50–79 %) y `low` (< 50 %). Umbrales PROVISIONALES [S]
   en constantes exportadas; la pantalla les pone icono, texto y tono (el estado nunca va solo por color, CLAUDE.md).

## Consecuencias y límites

- **Es una definición, no un hecho**: los porcentajes, el «un entreno por día» y el «`skipped` cuenta en contra» son decisiones mías a
  validar con profesionales reales. Cambiarlas es tocar un fichero y sus pruebas, y avisar a T8.1 para que su SQL siga igual.
- **Solo ve el plan vigente**: si el profesional publica otra versión a mitad de periodo, los días anteriores se evalúan con la
  estructura nueva (no hay historial de versiones en el cliente). Un periodo largo tras un cambio de plan mezcla las dos cosas.
- **`ends_on` se ignora**, como en «Hoy»: una dieta pasada de su fecha de fin sigue planificando hasta que se publique otra.
- **Incluir «hoy» penaliza**: las comidas de hoy que aún no han llegado a su hora cuentan como no hechas. Decidir si el periodo acaba
  ayer o hoy es de la pantalla; el dominio cuenta lo que le pidan.
- **La regla del día está repetida**: `todayView` (feature `today`) y `scheduledDayOn` hacen lo mismo y una feature no puede importar el
  dominio de otra. Una prueba compara las dos sobre nueve configuraciones y 45 días cada una para que no se separen. El entreno de
  «Hoy» (`workoutView`, T5.3) NO copia la rotación: sin días de la semana no hay día que toque, y por eso la adherencia solo aplica
  `scheduledDayOn` a una rutina cuando algún día fija `weekdays`; en ese caso las dos coinciden y otra prueba lo comprueba (cuatro
  configuraciones, 45 días). Si se sigue copiando la regla, debe pasar a una utilidad compartida de `core/utils`.
- **Sin SQL todavía**: T8.1 reescribirá la cuenta en SQL (para `client_activity.adherence_7d`) y las pruebas de este dominio son su
  contrato: «datos de prueba iguales, cifra igual».
- **Sin interfaz ni persistencia**: nada se guarda y no hay pantalla; T5.9 la enseñará con `adherenceLevel`.
