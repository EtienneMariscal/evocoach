# 0061 · Fotos de progreso IV: galería del cliente, borrado y comparador

- **Estado**: Aceptada
- **Fecha**: 2026-12-15
- **Tarea relacionada**: T7.4 (plan §13, M7: «Galería del cliente + borrar + comparador»; aceptación: «Borrar elimina fila y objeto»). Sin migración y
  sin dependencias nuevas (`expo-image` ya entró con T7.1: no hace falta otra build nativa).

## Contexto

La base de datos ya deja a la persona hacer todo lo que esta tarea necesita con SU sesión (migraciones 008 y 013): leer y borrar las filas de
`progress_photos` donde `client_id` es ella, y leer y borrar los objetos de su carpeta de `progress-photos` (políticas
`progress_photos_objects_select_own` y `progress_photos_objects_delete_own`). No hace falta migración. Lo que faltaba era enseñar las fotos
(que son un dato de salud y viven en un bucket privado), poder borrarlas del todo y compararlas.

## Decisiones

1. **El cliente firma sus propias URLs con su sesión; no pasa por `photo-access`.** `createSignedUrl` bajo la política de lectura de su carpeta
   es lo que dice la regla 5 de `CLAUDE.md` («URL firmada propia (cliente)») y el plan §6.2 («con su sesión ya lee su propia carpeta»). Pasar por
   la función añadiría un salto por miniatura, un registro que el dueño no deja de todos modos (ADR 0060) y, sobre todo, dejaría la galería rota
   hasta que la función se despliegue (hoy no lo está en ningún proyecto). **Matiza ADR 0060 («Consecuencias»)**, que decía que T7.4 llamaría
   a la función: solo T7.5 (el profesional) la usa.
2. **La URL es una credencial y no llega al disco.** Una consulta por foto (`['photos', cuenta, 'url', foto]`, `usePhotoUrl`) que se pide cuando
   la foto aparece (la lista es virtualizada) y vale 600 s (`PHOTO_URL_TTL_SECONDS`; no los 60 s de `photo-access`, que es la del profesional:
   una galería pide cada miniatura al aparecer y con 60 s caducaría con la lista a medio recorrer). Su `staleTime` es lo que SIRVE la URL
   (540 s: hasta un minuto antes de caducar), así que al abrir una foto una URL que ya no sirve se vuelve a pedir sola y mientras llega se
   enseña «cargando» en vez de intentar una que va a fallar; una URL leída DESPUÉS de montar es nueva y una foto ya pintada no se recarga por
   que su URL envejezca, ni siquiera si la red se va y vuelve (`refetchOnReconnect` solo pide de nuevo la URL que no se llegó a leer). **`meta: { persist: false }`** es nuevo en `core/query/query-cache-persistence`: una consulta con esa marca no entra
   en el volcado cifrado de T6.7 (solo `=== false`; cualquier otro valor se guarda como siempre). Se la pone también a la lista de fotos: las
   fotos son solo online (plan §3.5) y una lista de disco sin sus archivos enseñaría huecos. `gcTime` = vigencia de la URL, y la imagen se pinta con
   `expo-image` y `cachePolicy="memory"` (plan §7.2: sin caché de disco para URLs firmadas). La URL no se registra (el `logger` no tiene campo
   para ella).
3. **La lista** (`photosRepository.list`): `progress_photos` bajo RLS con el cliente pedido de forma explícita, `local_date desc, id desc`,
   tope `PHOTO_LIST_LIMIT = 200` sin paginar (como la lista de clientes, ADR 0033) y aviso al llegar al tope; las filas se validan con Zod (una
   fila rara lanza `unknown` en vez de enseñar una galería a medias). Es una `FlashList` de dos columnas dentro de «Progreso → Fotos»,
   filtrable por postura (todas / de frente / de lado / de espaldas, cada una con cuántas hay y diciendo cuál está elegida). Sin lista leída se
   enseña la carga o el fallo con «Reintentar» (nunca «no tienes fotos» antes de saberlo), y una relectura que falla con la lista ya leída la
   deja y avisa. Guardar una foto (T7.2) invalida la lista.
4. **Borrar: primero el archivo y después la fila** (`photosRepository.remove`), con confirmación nativa destructiva que dice que no se deshace
   y que el profesional dejará de verla. Si falla entre los dos pasos, la foto sigue en la galería (con su fila), y repetir funciona: un archivo
   o una fila que ya no están no son un fallo. Al revés (fila primero) quedaría un archivo de salud sin fila, fuera de la galería y sin forma de
   quitarlo desde la app. Al confirmar el servidor la foto sale de la lista sin esperar a la relectura y se olvida su URL; la lista se vuelve a
   leer SIEMPRE, también si falla. Un fallo se avisa con el texto de su código y «Reintentar», que repite sin volver a preguntar. La ruta del
   archivo sale de los ids (`{cliente}/{foto}.jpg`, la que exige la base de datos), no de lo que se leyó. Mientras borra, la pantalla lo dice
   («Borrando la foto…») y tiene desactivados los botones; al terminar vuelve a la galería. Una URL ya firmada por `photo-access` para el
   profesional sobrevive hasta 60 s (ADR 0060); la fila desaparece ya, así que no puede pedir otra.
5. **El comparador** (`/client/photos/compare?photoId=…`) se abre desde una foto y pone dos de la MISMA postura (comparar de frente con de
   espaldas no dice nada: es lo que anticipaba ADR 0059 al obligar a elegir postura): la anterior a la izquierda («Antes») y la posterior a la
   derecha («Después»), con los días de calendario entre las dos (o «mismo día»). La pareja propuesta es la MÁS ANTIGUA de las demás (ver
   cuánto ha cambiado desde el principio), o la más reciente si la abierta ya lo es; una lista de opciones deja elegir otra. Sin otra foto de
   esa postura no hay con qué comparar y lo dice (el botón del detalle ya está desactivado y lo explica). Mínimo a propósito (palanca de recorte
   del plan): sin zoom, sin superposición, sin deslizador.
6. **Pantallas.** `/client/photos/[id]` (la foto entera, postura, día, tamaño, «Comparar con otra» y «Borrar la foto») y el comparador. Las dos
   leen la foto de la lista (`usePhotos`): sin ella, la carga o el fallo; si ya no está (se borró en otro dispositivo), lo dice. `PhotoImage` es
   el hueco con la foto: «cargando», o el texto de su código si falla y, solo donde no hay una tarjeta pulsable alrededor, «Reintentar» (un botón
   no va dentro de otro botón; en la miniatura se reintenta abriendo la foto). Si la URL llega pero la imagen no se descarga (`onError` de
   `expo-image`: la red se cae a medias, o la URL caduca con la pantalla abierta) lo dice también, y «Reintentar» pide otra URL
   (`useRefreshPhotoUrl`): sin esto quedaría un hueco vacío sin aviso. Cada foto lleva un nombre para el lector de pantalla («Foto de
   frente del 9 de diciembre de 2026»). Se reutiliza `QueryStatus`.
7. **Una nota de implementación.** El «ahora» de `usePhotoUrl` es la hora de montar (`useState(() => Date.now())`): la regla de pureza de React
   prohíbe `Date.now()` en el render, y es justo lo que hace falta (si la URL servía al abrir la foto, sirve para cargarla).

## Verificado

- `npm run check` en verde: 250 suites, 5052 pruebas (formato, lint, `tsc`, capas, `i18n:check`: 907 claves definidas, 784 usadas, sin faltantes ni
  huérfanas).
- Pruebas de T7.4, con `photosRepository` y `expo-image` sustituidos: dominio (23), repositorio (25: lista, URL firmada y borrado en sus dos pasos),
  hooks (26: URL firmada 13, borrado 6, subida 4, lista 3), la marca `persist: false` de la caché persistida y 36 de pantalla (galería, filtro, foto
  abierta, borrado y comparador, con la navegación real de `renderApp`).
- Mutación: 149 mutantes de dominio, repositorio, hooks, caché persistida y pantallas. 131 se detectaron a la primera y 18 sobrevivieron: 14 eran
  una aserción que faltaba (se añadió), 1 era un mutante mal formado (dejaba un error de sintaxis; ya lo detecta una prueba que existía), 2 eran
  condiciones redundantes que se quitaron del código (`isWaitingForNetwork` ya exige que no haya datos; el borrado de la pantalla es siempre el
  de su foto) y 1 es equivalente (`>=` frente a `>` al comparar la hora de lectura con la de montar: solo se distinguen con el reloj en la época 0).
  Después, al revisar, se añadieron `refetchOnReconnect` y el fallo de descarga de la imagen (4 pruebas) con 12 mutantes más. Resultado: 158 de 158 detectados, y la huella del árbol de trabajo es igual antes y después de cada tanda.

## No verificado

- **Nada contra un Storage real ni en un móvil.** Lo verificado es la lógica con `photosRepository` y `expo-image` sustituidos. Al primer uso real
  hay que comprobar: que `createSignedUrl` con la sesión del cliente firma su carpeta (la política de lectura lo permite; no se ha ejecutado),
  que `remove` de un archivo que no existe responde sin error y con lista vacía (es lo que dice la documentación de Storage), que borrar quita de
  verdad el archivo (no solo la fila) y que la foto sale de `photo-access` con 404 tras borrarla.
- **`cachePolicy="memory"` de `expo-image` no escribe en disco.** Es lo que dice su documentación; no se ha mirado el almacenamiento del móvil.
- **Peso de la galería.** No hay transformaciones de imagen: cada miniatura descarga el archivo entero (≤ 600 KB). Con 200 fotos y todas
  vistas serían unos 120 MB; la lista es virtualizada y la memoria guarda lo cargado, pero un móvil con datos móviles lo notaría. Mejora
  futura: las transformaciones de Storage (plan de pago) o una miniatura que se genere al subir.
- **Lista de opciones del comparador sin virtualizar** (hasta ~200 filas): aceptable, no medido.
- **Accesibilidad en móvil** (TalkBack, fuente grande): los nombres, roles y estados están en las pruebas; falta pasarlo por el lector real.
- **Salir de la pantalla mientras se borra.** Si el borrado falla después de salir, no hay aviso de error: el callback de la pantalla no corre
  una vez desmontada (la lista se relee igual y la foto sigue en la galería, así que el estado que se ve es el cierto). Y si sale bien, la
  pantalla no vuelve atrás porque ya no está. Mejora posible: avisar desde la mutación y no desde la pantalla, como hace publicar un plan (ADR 0044).
- **`FLAG_SECURE`** (T9.12): estas pantallas enseñan fotos de salud y deberían bloquear la captura de pantalla; no se hace aquí.

## Alternativas descartadas

| Opción | Por qué no |
| --- | --- |
| Que el cliente pida sus URLs a `photo-access` | Un salto más por miniatura, y la galería no funcionaría hasta desplegar la función |
| URLs de 60 s como las del profesional | Caducan con la lista a medio recorrer; habría que renovar cada miniatura varias veces |
| Guardar las URLs (o la lista) en la caché persistida | Una credencial a un disco que no la necesita; y una lista sin sus archivos enseña huecos |
| Borrar primero la fila | Si falla el segundo paso queda un archivo de salud sin fila, fuera de la galería |
| Renovar la URL con un temporizador mientras la foto está en pantalla | La imagen se recargaría cada pocos minutos sin motivo: una foto ya pintada no necesita su URL |
| Comparar fotos de cualquier postura | No dice nada; ADR 0059 ya obligó a elegir postura para esto |
| Paginar la galería | 200 fotos son más de un año de fotos semanales de tres posturas; sin paginar basta y avisa del tope |

## Consecuencias

- T7.5 (visor del profesional) usa `photo-access`, no `usePhotoUrl`; comparte el aspecto del hueco, no el hook.
- T9.2/T9.3 (retirar el permiso de fotos) no cambian esta galería: es la de la propia persona.
- T9.5 sigue barriendo archivos huérfanos de subidas que fallaron (T7.2); borrar desde aquí no los deja.
- T9.12 añade `FLAG_SECURE` a las pantallas de fotos (esta y la de captura).
- Cada pantalla nueva con una URL firmada o un dato que no deba quedarse en el disco usa `meta: { persist: false }`.
