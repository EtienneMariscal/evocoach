# 0072 · El umbral de inactividad del profesional: se edita en sus ajustes y manda en el Panel

- **Estado**: Aceptada. Una cosa sigue siendo SUPOSICIÓN [S]: que el valor de fábrica (3 días) y el tope (30) sean los útiles; la base ya los fijaba desde la
  migración 002 y aquí no se cambian.
- **Fecha**: 2026-12-21
- **Tarea relacionada**: T8.4 (plan §13, M8: «Umbral de inactividad por profesional»; aceptación: «Cambia el criterio de alerta»). Sin migración, sin
  dependencias npm nuevas y sin módulos nativos. Cierra el límite que dejó la 0071 («el umbral no se enseña ni se edita aquí») y es lo que la 0070 llamó «lo que
  cambiará T8.4».

## Contexto

`professional_profiles.inactivity_threshold_days` existe desde la migración 002 (`smallint`, por defecto 3, `CHECK` de 1 a 30) y es lo que usa
`get_dashboard` cuando se llama sin argumento (0070); el Panel (0071) lo llama así. Faltaba que el profesional pudiera ver y cambiar ese número, y que el Panel
cambiara de criterio al hacerlo.

## Decisiones

1. **Sin migración.** La columna ya tiene `GRANT UPDATE` para `authenticated` y la política `professional_profiles_update_own` limita la escritura a la fila
   propia; el `CHECK` lo repite el servidor (`23514`). Se escribe y se lee con consultas directas bajo RLS, como el resto de ajustes simples (CLAUDE.md:
   «CRUD simple vía repositorios bajo RLS»); una RPC no añadiría nada. Lo que sí faltaba era una prueba pgTAP de que el profesional lo cambia él mismo y de que el Panel
   (sin argumento) cambia de criterio (`039_dashboard`: 9 pruebas nuevas, 61 en total) con el profesional como actor y no `postgres`, y que no puede tocar el de otro.
2. **Vive en `features/dashboard`, no en `settings`.** Es el criterio del Panel; `settings` solo lo monta. La tarjeta `InactivityThresholdCard` se exporta por
   el `index.ts` de `dashboard` y `SettingsScreen` la recibe como `children` solo en la zona del profesional (`ProfessionalSettingsScreen`); el cliente no la
   tiene y no se lee su umbral. Así `settings` no importa nada interno de `dashboard` y la capa de dominio (`inactivity-threshold.ts`: rango 1–30, lectura del
   texto y «¿es un cambio?») queda junto a lo que decide quién es inactivo.
3. **Un número entero de días, de 1 a 30, escrito en un campo.** `parseInactivityThreshold` admite espacios en los bordes y ceros a la izquierda y distingue
   tres fallos con su texto: vacío (`required`), no es un entero (`invalid`: decimales, signos, letras, cifras de otros alfabetos; un `3,5` no se redondea) y fuera de
   rango (`range`, por grande que sea el número). Se eligió un campo y no un deslizador ni un selector: 30 opciones son demasiadas para una lista, un deslizador no
   se maneja bien con TalkBack y el campo numérico es el que ya usa el resto de la app.
4. **Se guarda con un botón, no al teclear.** Un número a medias («1» de camino a «14») cambiaría el criterio del Panel por el camino. El botón está desactivado
   mientras el texto no vale o es el que ya está guardado (escrito como sea: `03`, ` 3 `), y «Hecho» del teclado hace lo mismo que el botón (con las mismas
   condiciones). Un envío a la vez: una marca (`useRef`) cierra el hueco entre la pulsación y el siguiente dibujo, que es cuando `isPending` llega. Tras guardar
   se enseña lo que devolvió la base (no lo que se escribió) y «Guardado. El Panel ya usa este número.», que se quita al volver a escribir.
5. **El Panel se vuelve a leer al guardar.** El umbral lo aplica el SERVIDOR al decidir quién es `inactive`, así que la app no recalcula nada: `useSaveInactivityThreshold`
   deja el valor nuevo en la caché y marca como desactualizada la consulta del panel (`dashboardKey`, ahora en `hooks/dashboard-keys.ts` con la del umbral), que
   se lee de nuevo si la pestaña está montada o al recuperar el foco. Si el guardado falla no se toca ni la caché ni el panel.
6. **Los fallos** usan el catálogo de errores (ADR 0018): `execute` traduce; sin fila (no es profesional, o su alta no acabó) es `not_found`; una respuesta con
   otra forma, o un número fuera de rango que no puede venir de la base, es `unknown`; un `CHECK` es `validation`. El aviso lleva el texto de su código y, si se
   puede repetir, «Reintentar», que manda lo que haya escrito EN ESE MOMENTO (no el número del intento que falló). Un fallo al leer se enseña en la tarjeta con su
   «Reintentar»; sin red es `network`, nunca «cargando» (ADR 0023).
7. **Accesibilidad.** Etiqueta visible («Días sin actividad»), ayuda («Un número entero de 1 a 30.»), el error sale en el propio campo y se anuncia (`Input`), título
   de sección como encabezado, botón de 48 dp ocupado mientras guarda, y los avisos («Guardado…», «Cargando…») con región viva. El estado nunca va solo por color.
8. **La caché.** La consulta del umbral no se excluye del volcado cifrado de la T6.7 (no es un dato de salud ni de un tercero); se vacía con el resto al irse la
   cuenta. `jest-setup.ts` sustituye también `readThreshold` y `saveThreshold` (3 días, devuelve lo que recibe) para toda la suite.

## Límites conocidos (decididos)

- **[Resuelto por la migración 030 y el ADR 0073: la política se quitó y el cliente ya no lee esa fila.] El cliente vinculado puede LEER el umbral de su profesional.** La política `professional_profiles_select_linked` (migración 003, anterior a esta tarea) deja a
  un cliente ver la fila entera de su profesional (también `registration_number` y `inactivity_threshold_days`); lo comprobé contra el PostgREST local. La app del
  cliente no la lee (el nombre le llega por `my_professional()`, ADR 0027), pero con la API sí se puede, y saber cuántos días de silencio disparan el aviso permitiría
  ajustar el comportamiento a él. No es un dato de salud y no se cambia aquí una política existente sin pruebas nuevas (CLAUDE.md); la solución limpia sería sacar el
  umbral de esa tabla (o dar una vista/RPC con solo las columnas públicas) y queda como tarea aparte.
- **El umbral es único para toda la cartera.** No hay uno por cliente (un cliente que entrena una vez por semana saldría «inactivo» con 3 días); es lo que
  dice la tarea («por profesional»).
- **Cambiarlo no avisa a nadie ni deja rastro**: no hay histórico de cambios y las alertas de inactividad al profesional (push) son T8.7 y T8.8, que leerán el
  mismo valor.
- **No se enseña desde el Panel**: está en Ajustes. Mostrar «inactivo = N días» en la tarjeta del Panel sería una mejora de claridad aparte.
- **Si dos dispositivos lo cambian a la vez gana el último** (sin control de concurrencia): es un número suelto, no una edición larga como las de los planes (ADR 0041).

## Seguridad

- Sin migración y sin tablas nuevas: no hay RLS ni permisos que cambiar. La escritura solo llega a la fila propia (`professional_profiles_update_own`, `with check`)
  y a la columna con `GRANT UPDATE`; un cliente, o un profesional sobre la fila de otro, toca 0 filas (la app lo trata como `not_found`). Comprobado contra PostgREST local
  con un profesional y un cliente semilla (lectura y guardado propios, `CHECK` en 0 y 31, fila ajena sin cambios) y por pgTAP.
- El valor no va a ningún registro ni a ninguna etiqueta (no es dato de salud, pero el `logger` solo recibe códigos igualmente, regla 4).

## Verificado

- `npm run check` (formato, lint, tipos, capas, `i18n:check` y Jest): 289 suites / 5 984 pruebas en verde. Nuevas 85: 30 de dominio (lectura del texto, rango, «¿es un
  cambio?»), 19 del repositorio (tabla, columna y fila de cada consulta, sin fila, forma y rango del resultado, errores sin datos de la persona), 8 del hook (usuario,
  caché, panel desactualizado, otra cuenta, fallo, sin sesión, `isPending`) y 28 de pantalla (tarjeta solo del profesional, carga y fallo con «Reintentar», guardar con
  espacios y ceros, extremos 1 y 30, «Hecho» del teclado, mismo número, cada texto de error, fallo con y sin «Reintentar», doble pulsación, el Panel que se vuelve a leer).
  Una pasada completa dio dos tiempos agotados (5 s) en pruebas ajenas a esta tarea cuando el equipo iba cargado (`navigation`, `use-plans`); en aislamiento y en la pasada
  siguiente pasan, y la tarjeta añade unos 0,2 s a la del profesional (medido con y sin ella).
- pgTAP (`supabase test db`): 44 ficheros / 3 832 pruebas en verde; `039_dashboard` pasa de 52 a 61 (el profesional cambia su umbral y el Panel cambia de criterio; no puede
  tocar el de otro).
- PostgREST local (supabase-js 2.120, profesional y cliente semilla): lectura y guardado de la fila propia con la forma exacta de las consultas del repositorio; `CHECK`
  `23514` con 0 y con 31; el cliente y el profesional sobre filas ajenas no cambian nada y no dan error; `get_dashboard()` sin argumentos responde. Así salió también lo
  del cliente que LEE el umbral de su profesional (Límites).
- Mutación (un cambio cada vez, huella del código igual antes y después): 95 mutantes (24 de dominio, 17 del repositorio, 17 de hook y claves, 34 de la tarjeta y 3 de ajustes).
  92 murieron de entrada; sobrevivieron 3: un hueco real (nadie comprobaba qué columna se pide al guardar: se añadió la aserción y murió) y 2 equivalentes (`\d` ya es solo
  ASCII en JavaScript y el texto vacío se descarta antes, y `Text variant="heading"` ya da el rol de encabezado). 93 de 93 posibles.

## No verificado

- **Nada probado en un móvil**: ni el campo numérico con el teclado real y TalkBack, ni la fuente al máximo.
- Contra staging no se ha abierto la pantalla (no hay profesionales con clientes reales).
- El valor de fábrica y el tope [S] no se han contrastado con profesionales.
