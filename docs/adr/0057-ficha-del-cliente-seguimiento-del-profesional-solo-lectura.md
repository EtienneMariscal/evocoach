# 0057 · Ficha del cliente: el seguimiento (peso, medidas y entrenos) que ve el profesional, de solo lectura

- **Estado**: Aceptada
- **Fecha**: 2026-12-08
- **Tarea relacionada**: T5.10 (plan §13, M5: «Ficha del profesional: gráficas de peso/medidas e historial de entrenos»; dependencias T5.7 y T4.6; aceptación: «Solo con vínculo activo»). Sin migración.

## Contexto

La ficha del cliente (T4.6, ADR 0033) tiene cuatro pestañas y la de «Seguimiento» era un marcador («aquí estarán el peso, las medidas y los
entrenos»). Los datos ya existen: el cliente registra peso y medidas (T5.6, T5.7, ADR 0050 y 0053) y entrena (T5.4, T5.5, T5.8, ADR 0052,
0054 y 0055). Lo que faltaba era enseñárselos a su profesional, y hacerlo sin que ningún camino le deje ver nada de quien ya no es su cliente.

## Decisión

1. **La seguridad es la RLS, que ya estaba.** `body_measurements` y `workout_logs` / `workout_set_logs` tienen una política de lectura para el
   profesional (`client_id in (select private.my_client_ids())`: los clientes con vínculo ACTIVO) desde la migración de los registros del cliente
   (`client_logs`, la 006 del plan). Esta tarea NO añade migración ni política:
   son consultas directas bajo esa RLS. «Solo con vínculo activo» ya lo cubren las pruebas pgTAP existentes: `026_weight.test.sql` (el profesional
   con vínculo ve los pesos de su cliente, otro profesional ve cero y tras `end_link` el primero también ve cero), `008_client_logs.test.sql` (los
   registros del cliente, con la misma curva de vínculo) y la matriz `081_rls_matrix_logs.test.sql`. Además la ficha no se abre sin vínculo
   (`clientsRepository.get` da `null`) y el panel no se monta, así que ni se pide.
2. **Las mismas consultas del cliente, con el id del cliente.** Los repositorios ya recibían el cliente de forma explícita
   (`weightHistory(clientId)`, `measurementHistory(clientId, type)`, `history(clientId)`: lo dejaron previsto T5.6, T5.7 y T5.8). Se reutilizan tal cual;
   no hay repositorio nuevo ni consulta nueva.
3. **Claves propias del profesional, nunca las del cliente.** Los hooks del cliente (`useWeightHistory`, …) leen con la clave de la cuenta de la
   sesión; en la sesión del profesional eso sería su propio id (vacío). Los nuevos cuelgan de la cuenta del PROFESIONAL y del id del cliente:
   `['tracking', pro, 'client', cliente, 'weight' | 'measurements', tipo]` y `['workouts', pro, 'client', cliente, 'history']`. Así una lectura ajena nunca
   pisa ni se mezcla con las del propio cliente (una prueba lo comprueba en las dos direcciones), dos clientes no comparten consulta y la caché se vacía
   al irse la cuenta como siempre (ADR 0024). Las tres secciones se releen al recuperar el foco la ficha (el cliente registra desde su móvil).
4. **Tres secciones de solo lectura en una pestaña, cada una con su lectura.** `ClientTrackingPanel` (en `clients`) junta `ClientWeightSection` y
   `ClientMeasurementsSection` (en `tracking`) y `ClientWorkoutsSection` (en `workouts`), importadas por el `index.ts` de cada feature (`clients` importa
   de ellas, nunca al revés). Cada sección lee, carga y falla por su cuenta: una lectura que no llega no esconde las otras dos.
   - **Peso**: el último valor, el día, lo que cambió y la gráfica. **Medidas**: el mismo selector de tipo que el cliente (se extrajo de `MeasurementsPanel` a
     `MeasurementTypeSelector`), la última medida del tipo, su cambio y su gráfica. **Entrenos**: los terminados, del más reciente al más antiguo, con el día,
     la duración y las series, de diez en diez («Ver más entrenos»; se leen como mucho 100, ADR 0055).
   - **Dicho de quien mira**: «Ha bajado 0,5 kg», «Aún no ha registrado su peso», no «Has bajado» ni «Aún no has…». Las claves de texto son nuevas
     (`tracking:clientView.*`, `workouts:clientHistory.*`); lo neutro (etiquetas, «Ha subido {{value}} desde el {{date}}» de las medidas) se reutiliza.
   - **Sin botones de registrar**: el profesional nunca escribe el seguimiento del cliente (la RLS tampoco lo deja).
5. **La gráfica se generaliza, no se copia.** `WeightChart` acepta ahora `describe` (el rango y la frase para el lector de pantalla, con la unidad que
   toque) y `testID`; sin ellos pinta lo de siempre. La gráfica de medidas usa el mismo dibujo con sus propios textos («Gráfica de Cintura del … al …: de 83 cm a
   81,5 cm…», «% de grasa» en %). Sus registros llevan el valor en `valueKg` por ser los del peso, sea cual sea la unidad: la gráfica solo mira el número.
6. **Piezas compartidas** (`features/feedback`): `QueryStatus` (cargando, o el fallo con el texto de su código y «Reintentar», también «sin red», ADR 0023) y
   `useRefreshErrorToast` (un refresco que falla con datos ya leídos avisa y deja lo leído). Las tres secciones nuevas son el cuarto, quinto y sexto uso de estos dos patrones; las tres
   pantallas del cliente que ya los repiten (peso, medidas y entrenos de Progreso) NO se han tocado en esta tarea. El hook lee `data` siempre (no solo con
   `isError`): `useQuery` solo avisa de los cambios de lo que se lee al pintar, y sin eso un uso que no mire `data` se quedaría con el resultado viejo.
7. **Pruebas.** Claves y hooks de las tres lecturas, `pageOfWorkouts` (dominio), `QueryStatus` y `useRefreshErrorToast`, y la pestaña con la app real
   (`client-tracking.test.tsx`, 32 casos): las lecturas con el id del cliente y solo al abrir la pestaña, peso (cambio hacia arriba, abajo y sin cambios, uno solo,
   ninguno), medidas (por tipo, % de grasa en puntos, vacía, selector que no se vuelve a montar), entrenos (orden, duración, sin horas, vacío, diez a la vez,
   tope de 100), y para cada una de las tres lecturas: cargando, fallo con «Reintentar» sin esconder las otras, refresco fallido con aviso, sin red y relectura al
   recuperar el foco; y sin vínculo no se lee nada.

## Consecuencias y límites

- **Sin pgTAP nuevo**: no hay SQL nuevo. La seguridad que se enseña aquí es la que ya prueban 026, 008 y 081 (arriba); no se ha ejecutado contra una base
  real en esta tarea (Docker no estaba en marcha) ni contra el PostgREST de staging: las consultas se comprueban contra un doble.
- **Las filas de entrenos no dicen qué día de la rutina era.** El entreno no está unido por clave al día del plan (`workout_logs.plan_day_id` va sin clave
  foránea, migración 006), así que no se puede traer el nombre en la misma consulta, y buscarlo exigiría leer el plan del cliente (que puede ser otro, o estar
  archivado). Cada fila dice el día del calendario, la duración y las series. El resumen de un entreno para el profesional (y con él el nombre del día y los pesos
  por serie) queda para cuando haga falta; el resumen de T5.5 es del cliente y sus filas allí abren una ruta de su zona, no la del profesional.
- **Los registros de medidas llevan el valor en `valueKg` al dibujarlos**, como se explica arriba: una limpieza futura puede renombrar el campo de la gráfica
  (`valueKg` → `value`) cuando se quite el último uso exclusivo del peso.
- **La relectura al recuperar el foco vive en `ClientWeightSection`** y vuelve a leer toda la familia del cliente (peso y medidas), no solo el peso: la sección
  de medidas no la pide por su cuenta. Mientras las dos vayan juntas en el panel da igual; si alguna vez se usa una sola, la relectura se sube al panel.
- **Sin fotos ni check-ins**: llegan con M7 (T7.5, T7.10); la pestaña los incorporará entonces.
- **Hasta 400 días de peso y de cada medida, y 100 entrenos**, como en el cliente; sin paginar. La gráfica dibuja los 90 más recientes (`CHART_MAX_POINTS`).
- **Sin caché en disco**: sin red, el profesional ve «sin conexión» con «Reintentar» (la caché persistida es T6.7).
- **No probado en un móvil**: las tres tarjetas con fuente grande, la gráfica con TalkBack y el cambio de pestaña con datos grandes.
