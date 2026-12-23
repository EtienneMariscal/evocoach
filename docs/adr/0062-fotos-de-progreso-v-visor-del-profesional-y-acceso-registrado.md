# 0062 · Fotos de progreso V: el visor del profesional, donde cada foto abierta es un acceso registrado

- **Estado**: Aceptada
- **Fecha**: 2026-12-15
- **Tarea relacionada**: T7.5 (plan §13, M7: «Visor del profesional vía `photo-access` + pantalla segura»; aceptación: «Cada vista genera
  `access_logs`»). Sin migración, sin dependencias nuevas y sin módulos nativos (no hace falta otra build).

## Contexto

El profesional lee los metadatos de las fotos de un cliente con vínculo activo y consentimiento (migración 011) y no tiene ninguna
política sobre `storage.objects` (013): el archivo solo le llega por la Edge Function `photo-access` (ADR 0060), que con su sesión
comprueba vínculo y consentimiento, escribe una fila en `access_logs` (`view_photo`, a la vista del cliente cuando T9.7 lo enseñe) y
devuelve una URL firmada de 60 s. Hay un límite de 120 peticiones cada 10 minutos por usuario. T7.4 dejó la galería del propio
cliente, que no pasa por la función (ADR 0061). Esta tarea es la otra mitad: lo que ve el profesional.

## Decisiones

1. **La entrada es una tarjeta en «Seguimiento» y dos pantallas de pila.** `ClientPhotosCard` (en `features/clients`, dentro de
   `ClientTrackingPanel`) solo navega a `/professional/client/[id]/photos` (la lista) y de ahí a `/professional/client/[id]/photos/[photoId]`
   (la foto abierta); el plan §5.1 las llama `clients/[id]/photos`. La tarjeta no lee nada: mirar el seguimiento no es mirar las fotos.
   Las pantallas son de `features/photos` y las une la ruta (`clients` no importa `photos`, como `plans` no importa `library`).
2. **Primero una lista sin imágenes; el archivo solo al abrir una foto.** `useClientPhotos(clientId)` es `photosRepository.list(clientId)`
   (la misma lectura de ADR 0061, que pide el cliente de forma explícita; la RLS solo la deja con vínculo activo y el permiso de fotos
   vigente del cliente) y se enseña como filas de día y postura, de la más reciente a la más antigua, con el filtro por postura de T7.4 y el
   aviso al llegar a las 200. **No hay miniaturas**, a propósito: cada archivo que el profesional recibe es un acceso registrado, así que una
   galería de miniaturas dejaría en el registro del cliente una fila por cada foto pintada en cada visita (decenas, sin que el profesional haya
   «mirado» ninguna), gastaría el cupo de 120 cada 10 minutos y entregaría al móvil del profesional más datos de salud de los que mira (RGPD,
   minimización). Quien abre una foto la ha elegido, y eso es lo que queda constancia. Sin permiso (o sin fotos) la lista llega vacía y la
   pantalla dice «No hay fotos que puedas ver: puede que aún no haya subido ninguna o que no haya dado su permiso», sin distinguirlo (la RLS
   tampoco lo distingue) y sin afirmar nada de más. Un texto sobre la lista avisa de que cada foto que se abre queda registrada.
3. **Una apertura es un acceso.** `usePhotoAccessUrl(photoId)` (consulta `['photos', cuenta, 'access', foto]`) llama a
   `photoAccessRepository.signedUrl` (`functions.invoke('photo-access', { body: { photoId } })`, respuesta validada con el contrato
   compartido; la ruta del archivo no viaja nunca). Para que no pida nunca más de lo que se abre: `staleTime: 0` y solo se usa una URL leída
   DESPUÉS de montar (al volver a abrir una foto se pide otra y no se enseña la de la apertura anterior, que puede haber caducado: 60 s),
   sin reintentos automáticos (`retry: false`) y sin volver a pedir al volver la red (`refetchOnReconnect: false`); «Reintentar» es una
   petición nueva y por tanto otro acceso (es lo cierto: se pidió otra vez). `gcTime` 60 s (lo que vale la URL) y `meta: { persist: false }`
   (ADR 0061): es una credencial al portador y no toca el disco. Una imagen ya pintada no se vuelve a pedir porque su URL caduque.
4. **El visor solo se monta con la foto en la lista.** La URL se pide dentro de `ClientPhotoViewer`, que solo se pinta si la foto está en
   `useClientPhotos`: una foto que ya no está (el cliente la borró o retiró el permiso) lo dice y no pide nada, y mientras la lista carga o
   falla se enseña la carga o el fallo con «Reintentar», nunca «ya no está» antes de saberlo. Abrir el visor vuelve a leer la lista (es una
   lectura sin acceso registrado) y, si esa relectura falla con la lista ya leída, la lista la deja y avisa.
5. **`PhotoFrame` es el hueco con la foto, compartido.** Se extrae de `PhotoImage` (T7.4): recibe cómo va la URL (`PhotoUrl`) y qué hacer para
   pedir otra, y lleva la política de imagen en un solo sitio: `expo-image` con `cachePolicy="memory"` (nada de disco), «cargando», el texto
   del código si la URL falla y, si la URL llega pero la imagen no se descarga (`onError`), un aviso con «Reintentar» que pide otra URL.
   `PhotoImage` es el hueco con la URL propia del cliente (`usePhotoUrl`) y el visor del profesional, el de la URL de `photo-access`.
6. **«Pantalla segura» en esta tarea es una pantalla propia, sin copia de la foto.** Es una ruta dedicada, sin caché de disco, con una URL de
   60 s que no se guarda ni se registra, y con la lista y las URLs fuera del volcado de la caché. **Bloquear la captura de pantalla
   (`FLAG_SECURE`) no está**: necesita un módulo nativo (`expo-screen-capture`, que no está instalado) y por tanto una build nueva, que
   no se lanza sin permiso; es T9.12 (que ya depende de esta tarea), como dejaron dicho los ADR 0060 y 0061.
7. **El límite de 120 cada 10 minutos no se toca.** ADR 0060 dejaba a T7.5 ajustarlo «con el visor real»; con una lista sin imágenes cada foto
   abierta es una petición, así que no hace falta.
8. **No incluido: el comparador del profesional.** El plan §5.1 habla de «galería y comparador» en esta pantalla, pero T7.5 se titula «visor» y
   ninguna otra tarea del plan lo recoge. Comparar son dos accesos (dos fotos abiertas); queda como seguimiento posible, reutilizando
   `comparisonCandidates`, `defaultCompanion` y `orderForComparison` de T7.4.

## Verificado

- `npm run check` en verde: 255 suites y 5114 pruebas, 925 textos definidos y 802 usados (`i18n:check`), capas sin violaciones (528 módulos).
- **Una apertura = una petición** (pantalla, con `photoAccessRepository` sustituido): abrir la lista no pide ningún archivo ni pinta ninguna
  imagen; abrir una foto llama una vez con SOLO su id; volver a abrirla llama otra vez y no enseña la URL anterior; un fallo (`forbidden`,
  red) no se repite solo durante 30 s y «Reintentar» hace exactamente otra petición; si la URL llega pero la imagen falla (`onError`),
  «Reintentar» pide otra URL.
- **El repositorio**: el cuerpo lleva solo `photoId`; cada estado HTTP (401, 403, 404, 429, 400, 5xx) sale como su código del catálogo y un
  fallo de red como `network`; seis formas de respuesta inválidas son `unknown` y nunca llegan a la pantalla.
- **El hook** (`usePhotoAccessUrl`): `staleTime` 0, `gcTime` 60 s, sin reintentos ni refetch al reconectar, fuera del volcado de disco; solo usa
  una URL leída tras montar; sin conexión es un fallo de red (no «cargando» sin fin) incluso con la URL de una apertura anterior aún en
  memoria, y un error viejo no se enseña mientras la petición de la apertura nueva está en marcha.
- **La lista y el visor**: orden de la más reciente a la más antigua aunque el servidor las mande revueltas, filtro por postura con cuentas, el
  texto sin distinguir «sin fotos» de «sin permiso», aviso de tope en las 200 (y no en 199), fallo de la lista con «Reintentar» y aviso si
  una relectura falla con la lista ya leída, foto que ya no está sin pedir ningún archivo, y «ni cargando ni no está» mientras se lee la
  lista. La imagen se pinta con `cachePolicy="memory"`, la foto entera (`contain`) y con su nombre accesible.
- **Mutación**: 89 mutantes de la tarea (repositorio, hooks, claves, `PhotoFrame`, `PhotoImage`, lista, visor, tarjeta y `routeParam`), todos
  detectados y con la huella de ficheros igual antes y después. La primera ronda dejó dos supervivientes (el orden de la lista y la clave de
  fila, que las pruebas no distinguían porque los datos ya llegaban ordenados y sin días repetidos) y llevó a dos pruebas nuevas; la
  autorrevisión encontró el caso límite del hook de arriba, que ahora tiene dos pruebas más.

## No verificado

- **Nada contra la función real ni en un móvil.** La función `photo-access` no está desplegada en ningún proyecto (desplegarla pide permiso) y lo
  verificado es la app con `photoAccessRepository` y `expo-image` sustituidos. Al primer uso real hay que comprobar: que `functions.invoke`
  envía la sesión del profesional, que la respuesta tiene la forma del contrato, que el host de la URL firmada es el público (en local sale el
  interno, ADR 0060) y que cada apertura deja UNA fila en `access_logs`.
- **Retirar el permiso entre la lista y la apertura.** La función responde `forbidden` y la pantalla enseña el texto de ese código, con
  «Reintentar» (que también será denegado). Probado con la función sustituida; sin ver con una retirada real (T9.2, T9.3).
- **El cliente aún no ve quién abrió sus fotos** (T9.7): hasta entonces el registro existe pero no se enseña.
- **`FLAG_SECURE`** (T9.12): hoy el profesional puede hacer una captura de pantalla de la foto.
- **Accesibilidad en móvil** (TalkBack, fuente grande): los nombres, roles y estados están en las pruebas; falta pasarlo por el lector real.

## Alternativas descartadas

| Opción | Por qué no |
| --- | --- |
| Una galería de miniaturas pidiendo la URL de cada una | Una fila en el registro del cliente por foto pintada y por visita, el cupo de 120 cada 10 minutos en peligro, y más datos de salud en el móvil de los que se miran |
| Pedir las URLs de todas las fotos al abrir la lista y guardarlas | Lo mismo, más una credencial en memoria que nadie ha elegido abrir |
| Reutilizar `usePhotoUrl` (con `staleTime` de 540 s y reutilizando la URL) | Volver a abrir una foto no dejaría registro y la URL guardada podría haber caducado; y la política de reintentos y de reconexión repetiría accesos |
| Reintentos automáticos de la consulta de la URL | Cada intento que llega al servidor es una fila en `access_logs` (la función registra antes de firmar) |
| Mostrar la foto sin comprobar que está en la lista | Se pediría el archivo de una foto que ya no se puede ver, y el acceso quedaría registrado igualmente |
| `FLAG_SECURE` ahora con `expo-screen-capture` | Es un módulo nativo: pide una build nueva, que no se lanza sin permiso; ya es T9.12 |
| Subir el límite de la función | No hace falta con una petición por foto abierta |

## Consecuencias

- T9.7 (que el cliente vea quién ha accedido a sus datos) encontrará una fila `view_photo` por cada foto que el profesional abra; no habrá filas
  por simplemente mirar la lista.
- T9.2 y T9.3 (retirar el permiso de fotos): la siguiente lectura de la lista llega vacía y la siguiente petición de una foto da `forbidden`; una
  URL ya firmada sobrevive hasta 60 s (ADR 0060).
- T9.12 añade `FLAG_SECURE` al visor del profesional y a las pantallas de fotos del cliente.
- Un comparador del profesional (seguimiento posible) abre dos fotos: dos accesos.
- Cada pantalla nueva que llame a `photo-access` debe pedir la URL cuando la persona abre la foto, no antes, y sin reintentos automáticos.

> **Nota (2026-12-23, ADR 0083, T9.3):** la lista se vuelve a leer sola cada 10 s con la pantalla delante; si el permiso se retira o la foto se borra, el visor abierto se cierra.
