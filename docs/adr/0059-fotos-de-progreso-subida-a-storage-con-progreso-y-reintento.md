# 0059 · Fotos de progreso II: subida a Storage con progreso, reintento idempotente y permiso de fotos

- **Estado**: Aceptada
- **Fecha**: 2026-12-14
- **Tarea relacionada**: T7.2 (plan §13, M7: «Subida a Storage con progreso y reintento (online)»; aceptación: «Objeto en la carpeta del
  cliente»). Sin migración y sin dependencias nuevas (`expo-file-system` ya entró con T7.1, ADR 0058: no hace falta otra build nativa
  para esta tarea).

## Contexto

La base de datos ya tiene todo lo que hace falta (migraciones 008 y 013): el bucket privado `progress-photos` (solo `image/jpeg`, ≤ 3 MiB,
ruta `{client_id}/{photo_id}.jpg`), sus políticas (solo el dueño de la carpeta inserta, lee y borra; ninguna de UPDATE) y la tabla
`progress_photos` (metadatos; `storage_path` atado por CHECK a `client_id/id.jpg`; solo `insert` de las columnas de la API). Lo que faltaba
era subir el archivo desde el móvil con una barra de avance, poder repetirlo sin duplicar y decidir qué pasa con el permiso de las fotos.

## Decisiones

1. **La subida la hace `expo-file-system` (`File.upload`), no `supabase-js`.** La documentación de `upload` de `supabase-js` no ofrece
   progreso y, para React Native, enseña a decodificar el archivo entero a un `ArrayBuffer` (base64) en la memoria de JS. `File.upload` envía
   el archivo desde el disco (se leyó el código de Android: `asRequestBody` de OkHttp, no pasa por JS), avisa del progreso (`onProgress`:
   `bytesSent`/`totalBytes`, como mucho cada 100 ms) y acepta una `AbortSignal`. Va contra la API REST de Storage con la sesión de la
   persona (`Authorization: Bearer <token>` leído con `getSession()` justo antes de subir) y la clave pública (`apikey`), de modo que
   la RLS de `storage.objects` es la misma que con `supabase-js`. Es un POST con el cuerpo binario y `Content-Type: image/jpeg` (docs de
   Supabase, «standard uploads»): la subida binaria no pone el tipo sola, y el bucket lo comprueba. **Sin `x-upsert`**: la ruta es de un solo
   uso. Vive en `core/supabase/storage-upload.ts`, que NO se re-exporta desde el índice de `core/supabase` (así quien solo pide
   `getSupabase()` no carga el módulo nativo; mismo patrón que `execute`). Esto matiza ADR 0058: `photo-device.ts` ya no es el único fichero
   que importa `expo-file-system`.
2. **Qué es un fallo.** `File.upload` NO lanza con un HTTP no 2xx (lo dice su documentación): resuelve con `status` y `body`, y solo
   rechaza si no pudo leer el archivo, si la petición no llegó o si se canceló. Un rechazo es `network` (del error solo se guarda su
   clase, que puede llevar rutas del dispositivo); el cuerpo de una respuesta nunca se guarda ni se enseña. Un no 2xx pasa por
   `mapSupabaseError` con su estado: 401 `auth`, 403 `forbidden`, 413 y 400 `validation`, 429 `rate_limited`, 5xx `server`. Storage responde
   a menudo con **HTTP 400 y el estado de verdad en el cuerpo** (`{"statusCode":"409","error":"Duplicate"}`; docs, «standard uploads»):
   con un 400 se lee `statusCode` del cuerpo (o `error: "Duplicate"`, o el código `ResourceAlreadyExists`/`KeyAlreadyExists`) y manda ese
   estado; en cualquier otro estado manda el HTTP. Una subida cancelada con la señal lanza `UploadCancelledError` (clase aparte, sin el
   módulo nativo): no es un fallo y no lleva aviso.
3. **Reintento idempotente.** Guardar es DOS pasos que no son una transacción: el archivo y la fila de `progress_photos`
   (`photosRepository.save`). El `id` de la foto (UUIDv7) lo fija el hook la primera vez que se guarda ESA foto (por su fichero) y no cambia
   al reintentar, y es a la vez el nombre del archivo y la clave de la fila. Con el mismo id, un archivo que ya estaba (`already_exists`: sin
   política de UPDATE no hay `upsert`, y la migración 013 ya anticipaba que la subida repetida debía contar como éxito) o una fila que ya
   estaba (`23505`) cuentan como hechos y se sigue por lo que falte. Otra foto, otro id; «Añadir otra» también.
4. **Si la fila falla por algo que repetir no arregla** (`forbidden`, `validation`…), el archivo recién subido se retira (barrido de buena fe: si
   falla solo se anota, `photos.orphan_cleanup_failed`) para no dejar una foto de salud sin fila. Si el fallo es de los que repetir arregla
   (red, 5xx), el archivo se deja para el reintento. Si la persona abandona tras un fallo así, queda un archivo huérfano en su carpeta
   privada: lo barrerá T9.5 (cron de huérfanos). Tampoco se cubre la ventana mínima entre «subido» y «fila» si la señal cancela justo
   ahí (la subida ya terminó: se escribe la fila igualmente).
5. **El permiso de las fotos se pide al guardar la primera** (la base de datos no lo exige: lo exige la pantalla, migraciones 011 y 013). Si
   no hay un consentimiento vigente `progress_photos` concedido (`current_consents`, bajo RLS), la pantalla enseña la petición en lugar del
   formulario y «Doy mi permiso» lo registra con `record_consent` (`source: 'app'`, `POLICY_VERSION` de `onboarding`, que ahora exporta). No
   se enseña nada hasta saber si hay permiso (ni un «sin permiso» antes de tiempo; el fallo de lectura sale con su código y «Reintentar»).
   **El texto es PROVISIONAL**, como todos los legales hasta T9.1: dice que son datos de salud, que quedan en la cuenta y que con el permiso el
   profesional también podrá verlas, y que se puede retirar. La retirada la ofrecerá T9.2 (ajustes de consentimientos); hasta entonces solo
   se puede dar. El profesional todavía no puede ver ninguna (el visor llega con T7.3/T7.5).
6. **Pantalla.** Tras la vista previa, `PhotoSaveSection`: postura (de frente, de lado, de espaldas: **se elige, sin ninguna por defecto**,
   para que una postura equivocada no estropee el comparador de T7.4) y día (`dd/mm/aaaa`, hoy por defecto, con «Hoy»; el esquema repite
   `progress_photos_date_range` y que no sea futuro; la validación del campo de día se movió a `core/utils/day-field.ts`, compartida con peso
   y medidas). Mientras sube: porcentaje (de 0 a 100, redondeado hacia abajo: el 100 solo sale con todo enviado) y barra con
   `accessibilityRole="progressbar"`; el avance cambia varias veces por segundo, así que solo el texto fijo «Subiendo la foto…» es región viva.
   Todo lo demás queda desactivado mientras sube. Si falla, el aviso lleva el texto de su código y «Reintentar» (solo si repetir puede salir
   bien) y la foto y lo elegido siguen en pantalla. Al guardar, el fichero del móvil se borra y se enseña «Foto guardada» con «Añadir otra» y
   «Hecho». **Salir de la pantalla mientras sube cancela la subida** (el fichero se va a borrar, que es lo que se estaba leyendo) y no
   avisa; un fallo que llega ya fuera de la pantalla sí avisa, pero sin «Reintentar» (no hay foto).

## Alternativas descartadas

- **`supabase.storage.from(...).upload`** con un `ArrayBuffer`: sin progreso y con el archivo entero en la memoria de JS; pide además
  `base64-arraybuffer` (una dependencia nueva) y `expo-file-system` para leerlo.
- **Subida resumable (TUS)**: Supabase la recomienda a partir de 6 MB; una foto de ≤ 600 KB no la necesita.
- **Guardar en la cola de sincronización** (outbox): el plan decide que las fotos son solo online en el MVP (§3.5) y el archivo no cabe en la
  cola (SQLite).
- **Un id nuevo en cada intento**: duplicaría la foto en cada reintento tras una respuesta perdida.
- **Subir la foto antes de elegir la postura** para ganar tiempo: dejaría archivos sin fila si la persona se arrepiente.
- **Postura «de frente» por defecto**: más rápido, pero los datos de postura equivocada no se arreglan (no hay edición).

## Consecuencias y lo que falta

- **No se ha probado contra un Storage real ni en un móvil.** Lo verificado es la lógica (Jest, con `expo-file-system` y los repositorios
  sustituidos), la lectura del código nativo de Android de `expo-file-system` y la documentación de Supabase. Docker no estaba en marcha: la
  forma exacta de las respuestas de Storage (éxito, duplicado, RLS, tamaño, tipo) sale de la documentación, que no cita el cuerpo de
  todas; por eso se leen las dos formas del duplicado y el estado del cuerpo. **Al primer intento real hay que comprobar**: que sube y la fila
  aparece, que repetir con el mismo id da «Foto guardada» sin duplicar, qué estado devuelve Storage al subir a la carpeta de otro y que la
  cabecera `Content-Type` llega al bucket (el `allowed_mime_types` lo rechazaría con otro tipo).
- **iOS (M12)**: la subida de `expo-file-system` en iOS no se ha leído (la documentación dice que el ejemplo de iOS pide 58.0.16 o posterior y
  da `sessionType` solo en iOS).
- **El tiempo de espera** de la subida en Android es de 60 s por conexión, lectura y escritura (OkHttp): una foto de ≤ 600 KB cabe de sobra
  incluso con una red mala; no se ha puesto otro tope.
- **La cola de «fotos que no se subieron»** no existe: si la persona sale tras un fallo, la foto se pierde y se vuelve a hacer. Es lo que
  pide el plan (solo online); una cola de fotos pendientes sería T10.x si los testers lo piden.
- **No hay tope de fotos por cliente** (T10.5) ni se enseña todavía lo guardado: la galería, el borrado y el comparador son T7.4; el visor
  del profesional (`photo-access`), T7.3 y T7.5.
- **La retirada del permiso** y los textos definitivos son T9.2 y T9.1. Hasta entonces el texto de la petición es provisional.
