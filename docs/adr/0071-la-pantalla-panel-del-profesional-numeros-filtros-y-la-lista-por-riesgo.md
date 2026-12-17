# 0071 · La pantalla Panel del profesional: números, filtros y la lista por riesgo

- **Estado**: Aceptada. Dos cosas siguen siendo SUPOSICIONES [S] heredadas de la 0070 y a validar con profesionales reales: que «adherencia baja» sea
  «menos de 50 %» y el orden por riesgo; esta pantalla solo las enseña, no las decide.
- **Fecha**: 2026-12-17
- **Tarea relacionada**: T8.3 (plan §13, M8: «Pantalla Panel (KPIs, lista por riesgo, filtros)»; aceptación: «Clientes inactivos arriba»). Sin migración, sin
  dependencias npm nuevas y sin módulos nativos. Lee la RPC `get_dashboard` de la T8.2 (ADR 0070).

## Contexto

La pestaña Panel era un marcador vacío desde la T2.8 («Aquí verás cómo van tus clientes»). La T8.2 dejó el panel en una sola llamada, ya ordenada por
riesgo y con tope de 500 filas. Falta la pantalla: unos números arriba para ver cómo va la cartera de un vistazo, la lista de clientes tal como la ordena el
servidor, y unos filtros para quedarse con quien necesita atención.

## Decisiones

1. **Una feature nueva, `src/features/dashboard/`** (`domain` → `data` → `hooks` → `ui`), que sustituye al marcador de `navigation`: se borran
   `placeholders.tsx`, su exportación y el texto `navigation:professional.panel.empty`. La ruta `src/app/professional/(tabs)/index.tsx` importa
   `DashboardScreen`. Sus textos son el espacio `dashboard`.
2. **El orden es el del servidor y la app no lo toca.** «Clientes inactivos arriba» (la aceptación) lo da `get_dashboard` (ADR 0070); la app solo pinta las
   filas en el orden en que llegan, y los filtros conservan ese orden. Una prueba comprueba que ni el repositorio, ni el filtro ni la lista reordenan.
3. **Los filtros** son cuatro: Todos, Inactivos, Adherencia baja y Check-ins (los sin contestar y los por revisar juntos). Se deciden por la BANDERA que
   envía el servidor, nunca por los contadores ni por los días (la regla de qué es «inactivo» es del servidor y del umbral del profesional: no se copia
   aquí). Cada botón dice cuántos clientes cumple, el elegido se anuncia como «seleccionado» (el estado no va solo por color) y el filtro vive en memoria:
   se conserva al releer el panel y vuelve a «Todos» al reabrir la app. No hay búsqueda por nombre: la lista ya está ordenada por riesgo y la búsqueda es de
   la pestaña Clientes (T3.4); si hace falta con 500 filas, es una tarea aparte.
4. **Los números de arriba** se calculan en el móvil sobre las filas recibidas (no hay una RPC de KPIs: sería otra llamada para sumar lo que ya llega):
   - **Adherencia media**: la media de quien tiene adherencia, redondeada al entero más cercano (el .5 sube). Un cliente sin adherencia (no había nada
     planificado) NO cuenta como 0 %: la tarjeta dice «Según N clientes con datos» y, si ninguno la tiene, «Sin datos», no 0 %.
   - **Clientes inactivos**: los que llevan la bandera `inactive`, «de N clientes».
   - **Check-ins sin revisar**: la SUMA de `checkins_to_review` (los enviados que el profesional aún no ha revisado), no los clientes que tienen alguno.
   Son de toda la cartera que llega, no del filtro elegido. Con el tope de 500 (`DASHBOARD_LIMIT`, que repite el `limit` del servidor) son los de las 500
   filas de más riesgo, y la pantalla avisa cuando llega al tope («Se muestran los 500 clientes con más riesgo»): la observación sin respuesta que dejó la
   revisión de la 0070.
5. **Cada fila es una tarjeta que abre la ficha del cliente** (`/professional/client/<id>`, con el id de la CUENTA, como desde Clientes): nombre, cuánto hace
   de su última actividad (hoy, ayer, hace N días; «sin actividad desde que se vinculó, hace N días» si nunca registró nada; «vinculado hoy» si es de hoy),
   la adherencia como número y las banderas. Las banderas llevan un signo y un tono además del texto (`!` para inactivo, adherencia baja y check-in sin
   contestar; `•` para un check-in por revisar, que es una acción a hacer y no un problema); el signo se oculta al lector de pantalla porque el texto de al
   lado ya lo dice. La adherencia del lado va SIN color: colorearla por nivel sería estado solo por color, y el aviso «Adherencia baja» ya sale de la bandera.
6. **Accesibilidad.** Cada fila es un solo botón con una frase («Hugo Ruiz. Última actividad: hace 5 días. Adherencia: 40 %. Inactivo. …»), cada número de
   arriba es un solo elemento («Clientes inactivos: 2. De 5 clientes», con su aclaración) y los botones de filtro miden al menos 48 dp (los trae el `Button`). Los textos largos crecen con la fuente (ninguna altura fija).
7. **El repositorio valida con Zod, con los campos nulables** (`full_name`, `last_activity_at`, `adherence_7d`, `adherence_computed_at`, `last_checkin_at`):
   los tipos generados de la RPC dicen «no nulo» para todo, porque PostgREST no sabe qué columnas de una función lo son (ADR 0070), así que manda el esquema.
   Un número fuera de rango (adherencia de 0 a 100, días y contadores enteros no negativos) o una forma distinta es `unknown`, nunca un panel a medias. Las
   banderas que la app no conoce (un servidor más nuevo que ella) se DESCARTAN en vez de romper el panel. Se llama sin argumentos: vale el umbral guardado.
   Quien no es profesional recibe `forbidden`; el mensaje del servidor no llega a ninguna pantalla (ADR 0018).
8. **Se mantiene al día.** Las pestañas siguen montadas al cambiar de una a otra, así que el panel se vuelve a leer al recuperar el foco la pestaña (un
   cliente desvinculado desde Clientes o un check-in recién revisado se ven al volver) y al tirar de la lista. Con datos, un refresco que falla deja la lista
   (obsoleta) y avisa con el texto del código; sin datos, el fallo se enseña con «Reintentar» (sin red es un error `network`, nunca «cargando», ADR 0023).
9. **La caché.** La consulta no se excluye del volcado cifrado de la T6.7 (no lleva `persist: false`), como la lista de clientes: sin conexión el panel enseña
   lo último que leyó, que es lo que pide el plan para esta pantalla («Caché obsoleta», §5.1). Se vacía con el resto cuando se va la cuenta.
10. **Las pruebas de la zona del profesional** abren el Panel (es su primera pestaña), así que `jest-setup.ts` sustituye el repositorio del panel por uno
    que responde «sin clientes» para toda la suite; las del repositorio lo restauran (`jest.unmock`) y las del panel ponen el suyo. Los flujos Maestro dejan
    de esperar el texto del marcador y esperan la pestaña `tab-panel` (que existe en cualquier estado del panel).

## Límites conocidos (decididos)

- **Sin sincronización de fondo ni notificaciones**: el panel se lee al abrir, al recuperar el foco y al tirar de la lista. Las alertas de inactividad al
  profesional (push) son T8.7 y T8.8.
- **Sin gráficas ni tendencia**: un porcentaje de siete días y cuánto hace de lo último. La evolución de cada cliente está en su ficha (T5.10).
- **La ficha no sabe de qué banderas venía**: abre el Resumen. Llevar al profesional a la pestaña concreta (check-ins por revisar, seguimiento) sería otra
  tarea.
- **No dice cuándo se leyó**: sin conexión (o con la caché persistida al abrir la app) el panel enseña la última lectura, y `days_inactive` es el de ese
  momento, así que un «activo hoy» puede ser de hace días. Enseñar la hora de la última lectura es una mejora aparte.
- **El umbral de inactividad no se enseña ni se edita aquí**: es del servidor y de los ajustes (T8.4).
- **Cuentas en periodo de gracia de borrado**: se siguen viendo, como ya dijo la 0070 (T9.4).

## Seguridad

- Sin migración y sin tablas nuevas: no hay RLS ni permisos que cambiar. La lectura es la RPC de la 0070, que comprueba el rol en el servidor y filtra por el
  `auth.uid()` de quien llama; la pantalla es de experiencia, la seguridad es del servidor.
- Los datos de salud de la lista (nombre y adherencia) no van a ningún registro ni a ninguna etiqueta: el repositorio lanza `AppError` con un código, y el
  `logger` solo recibe códigos (regla 4 de `CLAUDE.md`).
- La ficha a la que se llega sigue pidiendo su propia lectura bajo RLS: un id que no sea de un cliente vinculado da «no existe».

## Verificado

- `npm run check` (formato, lint, tipos, capas, `i18n:check` y Jest): 286 suites / 5 899 pruebas en verde. Nuevas: 29 de dominio (filtros, cuentas, KPIs,
  estado de actividad), 30 del repositorio (forma, rangos, nulos, banderas desconocidas, errores sin datos de la persona) y 31 de pantalla (orden del
  servidor, filas, números, filtros, vacío, carga, fallo con «Reintentar», refresco que falla, tope de 500, relectura al recuperar el foco).
- Mutación (un cambio cada vez, huella del código igual antes y después): 94 mutantes (34 de dominio, 19 de repositorio, 6 del hook y 35 de la interfaz).
  90 murieron de entrada; sobrevivieron 4 (dos cuentas cruzadas entre filtros porque la prueba daba el mismo número a los tres, un campo del repositorio con el
  mismo valor que otro, y el indicador «leyendo» de tirar de la lista) y se les añadió prueba: 94 de 94.
- Los flujos Maestro y la prueba que serializaba el árbol de `checkin-templates` se actualizaron al cambiar el marcador: `__tests__/e2e-flows.test.ts` comprueba
  que `tab-panel` existe y que ningún flujo busca ya un texto que no está.

## No verificado

- **Nada probado en un móvil**: ni la maquetación con la fuente al máximo y TalkBack, ni el rendimiento de la lista con 500 filas reales, ni los flujos Maestro
  (que ahora esperan `tab-panel`; Maestro sigue sin instalarse y no se han ejecutado).
- La migración 029 está en staging, pero no se ha abierto esta pantalla contra staging: no hay profesionales ni clientes con los que mirarla.
- Los umbrales y el orden por riesgo [S] siguen sin validarse con profesionales (0070).
