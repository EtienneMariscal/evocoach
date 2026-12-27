# 0068 · Pruebas de fotos y check-ins: recorridos de punta a punta y flujo E2E del check-in

- **Estado**: Aceptada
- **Fecha**: 2026-12-17
- **Tarea relacionada**: T7.11 (plan §13, M7: «Tests: pgTAP fotos/check-ins + unit + E2E»; aceptación: «Todo verde»). Sin migración, sin
  dependencias npm nuevas y sin módulos nativos (no hace falta otra build). Cierra M7.

## Contexto

M7 (T7.1–T7.10) ya trajo sus pruebas pieza a pieza: cada migración tiene su fichero pgTAP (`013` Storage, `030` RPC de sincronización,
`031` `request_photo_access`, `032`–`035` check-ins, `081` matriz de registros) y cada pantalla, hook y repositorio, sus pruebas de Jest. Lo que
faltaba no eran piezas sino **composición**: nada comprobaba que lo que hace una parte lo ve bien la siguiente (el job crea el check-in, el
cliente lo lee y lo envía, el profesional lo revisa, el cliente lee el comentario; o el cliente sube una foto, el profesional pide verla,
la retira o se va el vínculo), ni existía un flujo de Maestro para el check-in. Esta tarea añade esa capa y mide lo que las pruebas de M7 no
alcanzaban.

## Decisiones

1. **Dos recorridos pgTAP, sin duplicar las matrices.** Las pruebas por pieza siguen siendo la fuente de cada regla; los recorridos solo
   encadenan, con los actores de siempre, lo que esas piezas prometen entre sí.
   - `036_checkin_journey.test.sql` (54 pruebas): plantilla → preguntas → asignación → job (`create_due_checkins`) → el cliente lee su check-in
     y las preguntas → lo envía → bandeja del profesional → revisión con comentario → el cliente lee el comentario → la semana siguiente nace
     sola → a mitad de ciclo se sustituye una pregunta (`replace_checkin_question`): la nueva obliga, la archivada sigue pudiendo
     contestarse en un check-in ya creado y las respuestas viejas conservan su texto → `end_link`: el job no crea más, el profesional pierde la
     lectura y `review_checkin` da `not_linked`, y el cliente conserva su historial. Las comprobaciones hechas con un actor al que la RLS le
     oculta la fila usan los ids guardados antes (`ids` + `cid()`), porque `select … from checkins` daría `NULL` y `review_checkin(NULL)` es
     `validation`, no `forbidden`: un test así pasaría por la razón equivocada.
   - `037_photo_journey.test.sql` (37 pruebas): subir sin consentimiento (denegado), dar el consentimiento, subir, `request_photo_access`
     deja su fila en `access_logs`, el cliente ve quién abrió sus fotos y el profesional no lee ese registro, borrar objeto y fila (ni el
     profesional ni otro cliente pueden), el registro de acceso de una foto borrada sigue siendo del cliente, resubir en la misma ruta, la
     retirada del consentimiento y `end_link` surten efecto al instante, y el cliente conserva sus fotos y sus registros.
2. **Un flujo E2E del check-in (`e2e/checkin-review.yaml`) con un par propio YA dado de alta en la semilla.** Plan §9.3, flujo 7. Los otros
   flujos dan de alta a sus usuarios por la interfaz, pero aquí el check-in nace a las 08:00 locales del cliente por un job de pg_cron cada
   15 minutos, y un flujo de Maestro no puede esperar a eso ni lanzar una función SQL por su cuenta (no hay forma de orquestar `psql` desde
   un flujo). Por eso `supabase/seed.sql` deja a `pro-e` y `cli-e` con el alta hecha, el vínculo activo, un cuestionario de dos preguntas
   (una escala obligatoria y un texto opcional) y un check-in de hoy por responder. El cuestionario NO se asigna al vínculo: con la asignación
   el job (cada 15 minutos) crearía otro check-in mientras corre el flujo y el estado dejaría de ser determinista. El alta, la invitación, el
   cuestionario y su asignación ya los cubren `invite-redeem.yaml`, Jest y `036`. Todo el nombre y los textos de la semilla van sin acentos
   (`inputText` en Android solo admite ASCII). La semilla solo existe en local: nunca se aplica a staging ni a producción (`db push` va sin
   `--include-seed`).
3. **El flujo toca los ids que la prueba estática puede verificar.** La prueba de `__tests__/e2e-flows.test.ts` solo reconoce `testID`
   literales o plantillas escritas en el propio JSX. El botón de cada valor de la escala se construía con una constante
   (`${testID}-${valor}`), que la prueba no sigue; se escribe ahora en línea (`checkin-q-${question.id}-${valor}`, mismo valor en tiempo de
   ejecución) y el flujo lo toca con la expresión regular `checkin-q-.*-7`. La fila de la bandeja y la del historial llevan solo el id del
   check-in (que el flujo no conoce), así que se tocan por su texto: el nombre del cliente y el estado del check-in.
4. **Las pruebas estáticas del flujo vigilan lo que importa.** `e2e-flows.test.ts` comprueba que el flujo existe y que cada texto, `testID` y
   usuario sigue en el código, i18n y semilla (lo de todos los flujos), y, para este: que no da de alta a nadie, que entra como cliente, como
   profesional y otra vez como cliente cerrando la sesión entre cada uno, que el orden es enviar → bandeja → comentario → revisar →
   historial → leer el comentario, que contesta la escala antes de enviar, que no lleva etiqueta (así `npm run e2e` lo lanza) y que la semilla
   deja a `pro-e`/`cli-e` con rol, alta hecha, vínculo y check-in sin asignación. `000_harness.test.sql` acota a este par sus cuentas globales
   («antes del fixture no hay vínculos», «solo estos perfiles profesionales»), que antes contaban toda la tabla.
5. **Dos huecos de cobertura de Jest, cerrados.** Medida la cobertura de `features/checkins` y `features/photos` (98,9 % de sentencias, 96,2 %
   de ramas), las líneas que valía la pena cubrir eran comportamiento y no relleno: el hook `use-photo-consent` no tenía ninguna prueba propia
   (conceder deja la caché en «concedido» sin releer; sin sesión falla con `auth` y no llama al servidor; un fallo del servidor no cambia la
   caché), y dos ramas del formulario del check-in (quitar una opción ya marcada de una opción múltiple, y enviar cuando el formulario es la
   primera pantalla —sin atrás, como al abrirlo desde un enlace— que va a la pestaña). El resto de líneas sin cubrir son guardas de
   tipos, cierres de pantalla y ramas defensivas que otras pruebas ya ejercen por otro camino; no se persigue el 100 %.

## Límites conocidos (decididos)

- **El flujo E2E no se ha ejecutado**: no hay Maestro instalado en esta máquina (instalarlo pide permiso) ni se ha probado en un móvil. Se
  escribió con la documentación y se comprueba de forma estática, igual que `client-records.yaml` y `offline-sync.yaml`. «Flujo E2E verde»
  sigue pendiente de una ejecución real; `e2e/README.md` («Flujo del check-in») lista lo más probable que haya que ajustar.
- **El flujo gasta la semilla**: como los demás, necesita `npx supabase db reset` antes de cada ejecución (el check-in se responde y se revisa
  una sola vez).
- **No recorre** las otras formas de pregunta (número, sí/no, opciones), el borrador al reabrir, el envío sin conexión ni la bandeja con
  varios check-ins: los cubren Jest y la cola (`offline-sync.yaml`).
- **Los check-ins sin responder se acumulan** (uno por semana si el cliente no los contesta). Desde T9.9 se borran a los 28 días (ADR 0093).
- El aviso push del comentario (`checkin_reviewed`, T8.7/T8.11) y el registro de acceso de la apertura por el profesional (`view_checkin`,
  T9.7) siguen fuera, como decidió el ADR 0067.

## Seguridad

Solo pruebas, un bloque de datos de desarrollo en la semilla local y el `testID` de un botón. Ninguna tabla, política, permiso ni función
nueva. Los usuarios semilla usan la contraseña local de siempre y existen solo en la base local. No hay secretos nuevos ni valores con forma de
credencial en las pruebas (el escáner de secretos del CI las revisa).

## Verificado

- `npm run check` en verde: formato, lint, tipos, capas (582 módulos, sin violaciones), `i18n:check` (1163 claves definidas y 989 usadas, sin
  faltantes ni huérfanas) y 282 suites con 5781 pruebas (antes, 281 y 5761: +1 suite y +20 pruebas, 5 del hook de consentimiento, 2 del
  formulario y el resto, de la prueba estática de los flujos).
- **pgTAP** (`supabase db reset` y `supabase test db` con todos los ficheros): 41 ficheros y 3661 pruebas en verde, con la guarda estructural
  (`099`) y con los dos recorridos nuevos (54 + 37). Se ejecutó con Supabase local en marcha y se paró antes de la comprobación completa.
- **Mutación** (guiones aparte, un cambio cada vez, con la huella de los ficheros igual antes y después): 12 mutantes sobre el flujo, la
  semilla y el `testID` de la escala contra la prueba estática (uno sobrevivió, «el flujo no cierra la sesión entre un usuario y otro», y se
  añadió la comprobación que lo mata), 3 sobre las dos ramas nuevas del formulario y 5 sobre `use-photo-consent`. Final: 20 muertos, 0
  supervivientes.
- La cobertura de `features/checkins` y `features/photos` se midió ANTES de añadir las pruebas Jest nuevas (98,9 % de sentencias, 96,2 % de ramas); no se volvió a medir después.

## No verificado

- **Ningún flujo de Maestro se ha ejecutado en un móvil** (ver arriba), ni nada de M7 con TalkBack y fuente grande en el Android real.
- **`photo-access` sigue sin desplegarse** (ADR 0060): la función real no se ha probado contra Storage alojado.
- **Los recorridos pgTAP prueban SQL, no la app**: las pantallas se verifican con Jest y repositorios simulados, y las consultas contra PostgREST
  se comprobaron en T7.10 con guiones de una sola vez.
