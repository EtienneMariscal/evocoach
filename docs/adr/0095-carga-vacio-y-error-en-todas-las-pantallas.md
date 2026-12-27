# 0095 · Carga, vacío y error en todas las pantallas

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T10.3 («Estados vacío/error/carga en todas las pantallas», aceptación: «Revisión pantalla a pantalla»). Solo la app: sin migración, sin dependencias y sin módulos nativos.
  Completa el ADR 0023 (qué hacer con un fallo) y cierra un límite conocido del ADR 0002 (T6.9).

## Contexto

Cada pantalla nació con sus tres estados, pero cada tarea los escribió por su cuenta. Se revisaron las 64 rutas de `src/app` una a una. Los textos de «vacío» y de «ya no está» eran correctos en todas; los
fallos estaban en lo que pasa cuando algo sale mal:

| # | Qué pasaba | Dónde |
| --- | --- | --- |
| 1 | **«Reintentar» no hacía nada** si la app sabía que no hay red: TanStack Query devuelve la misma lectura en pausa y no lo vuelve a intentar | Todas las pantallas |
| 2 | Tirar hacia abajo para refrescar sin red terminaba en silencio, como si se hubiera refrescado | Clientes, Panel, Alimentos, Ejercicios, Peso, Medidas, Entrenos |
| 3 | Un refresco que falla con datos a la vista no decía nada: se veían datos viejos como si fueran actuales | Más de 20 pantallas y tarjetas (ficha, plan, «Hoy», invitaciones, ajustes, privacidad, recordatorios…) |
| 4 | Buscar algo nuevo sin red se quedaba en «Buscando…» para siempre | Alimentos y Ejercicios |
| 5 | «Pendiente de sincronizar» se quedaba en «Cargando…» para siempre si la base del dispositivo no se podía abrir o leer, y la insignia desaparecía | Zona del cliente |
| 6 | El mismo bloque de carga y error, copiado a mano en unos 15 sitios (algunos sin indicador, y con textos que se cortaban con la fuente grande) | Toda la app |

## Decisión

**1. Una sola forma de decirlo (`@/features/feedback`).**

- `QueryStatus` para una consulta sin datos: «cargando», o el texto del código de su fallo con «Reintentar». `ReadStatus` es lo mismo para lo que no es una consulta (la semana, que junta cuatro; la cola del
  dispositivo).
- `useRefreshErrorToast(query)` para una consulta con datos cuyo refresco falla: lo que se ve se queda y sale un aviso. Con `oncePerStreak` en las que se repiten solas (las fotos del cliente).
- `usePullToRefresh(query)` para el gesto de refrescar.

ESLint no deja importar `ActivityIndicator` en una pantalla ni llamar a un `refetch()` a secas. Las excepciones del indicador son la pieza común, la pantalla de arranque y el hueco de una foto.

**2. «Reintentar» lo intenta de verdad (`useRetryRead`, `core/query`).** Cancela las lecturas a la vista que se quedaron en pausa o fallaron y las pide de nuevo; su primer intento sale siempre (ADR 0023),
también cuando el sistema dice que no hay red y se equivoca. Repite **todas** las que están a la vista y no llegaron, porque solo hay un aviso a la vez y puede estar tapando el de otra.

**3. Sin red, los datos de otra búsqueda no valen.** Mientras llega la lista nueva se enseña la anterior; si la nueva se queda en pausa, se quita y se dice que no hay conexión (`searchResult`).

**4. La cola del dispositivo también puede fallar.** Quien la abre dice si no ha podido (`setSyncSessionOpenFailed`). La insignia pasa a «! No disponible» y la pantalla explica que, mientras no se abra, puede
que lo que se apunte no se guarde, con «Reintentar». Lo mismo si se abre pero no se puede leer.

**5. La revisión es una prueba (`src/__tests__/screen-states.test.tsx`).** Cada pantalla que lee algo pasa por los mismos cinco pasos: dice que carga, dice por qué falla, «Reintentar» vuelve a leer, enseña lo que
llega y, si el refresco falla, lo conserva y avisa. **Una ruta nueva de `src/app` hace fallar la prueba** hasta que entra en la tabla o en la lista de las que no leen nada, con su motivo.

## Lo que se deja como está

- El aviso de un refresco fallido sale también por falta de red. El ADR 0023 decía que no, pero la app lo hace así desde T3.4 y es lo útil: quien refresca sin cobertura tiene que saber que ve datos viejos. Se
  corrige aquel ADR. En **modo avión** no molesta: la relectura se queda en pausa, callada, y solo lo dice el gesto de refrescar.
- «Responder un check-in»: si ya no estaba pendiente y no se puede releer, la pantalla enseña el fallo en vez de conservar «ya no está pendiente». Sin datos no hay nada que conservar.
- La «última vez» de un ejercicio y la copia de los datos ya preparada son ayudas: si no se pueden leer, no salen y no avisan. Lo mismo el permiso de los datos de salud antes de una pantalla (quien manda es la base).
- Las pantallas de «ya no está» sin botón propio se cierran con la flecha de la cabecera.

## Alternativas descartadas

- **Un aviso global desde `QueryCache.onError`.** Descartado en los ADR 0018 y 0023: avisaría dos veces de lo que la pantalla ya enseña en su sitio.
- **`networkMode: 'always'` en las consultas** para que «Reintentar» funcione solo. Quitaría la pausa sin red, que es lo que las reanuda solas al volver la conexión.
- **Esqueletos de carga.** Son un cambio de diseño, no una corrección; el texto con el indicador ya lo lee el lector de pantalla.

## Consecuencias

- Unas 300 líneas menos de código, sin contar las pruebas.
- Una pantalla nueva con una lectura son dos líneas (`QueryStatus` y `useRefreshErrorToast`) y una fila en la tabla de la prueba.
- **No probado en un móvil**: ni el modo avión real, ni TalkBack o la fuente grande con el bloque común, ni una base local dañada de verdad. Llega con la siguiente build `preview`.
