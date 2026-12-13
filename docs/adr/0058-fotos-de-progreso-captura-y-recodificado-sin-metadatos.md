# 0058 · Fotos de progreso I: cámara, selector del sistema y recodificado sin metadatos

- **Estado**: Aceptada
- **Fecha**: 2026-12-13
- **Tarea relacionada**: T7.1 (plan §13, M7: «Captura/selector del sistema + permisos en contexto + re-codificación (sin EXIF)»; aceptación:
  «Foto ≤ 600 KB sin metadatos»). Sin migración. **Módulos nativos nuevos** (`expo-image-picker`, `expo-image-manipulator`,
  `expo-file-system`): hace falta un cliente de desarrollo nuevo (una build de EAS, con permiso expreso) para probarlo en el móvil.

## Contexto

Las fotos de progreso son datos de salud (RGPD art. 9) y el plan (§7.2, §8.1) fija cómo salen del móvil: bucket privado, sin EXIF,
lado mayor ≤ 1600 px, JPEG ≈ 0,8 y ≤ 600 KB, y «selector de fotos del sistema para no pedir `READ_MEDIA_IMAGES`». Esta tarea cubre solo
el primer paso: conseguir la foto y dejarla lista en el dispositivo. Subirla (T7.2), la galería y el comparador (T7.4) y el visor del
profesional (T7.5) vienen después.

La documentación de Expo (SDK 58) no dice nada de tres cosas de las que depende el diseño: si el selector de la galería necesita permiso
de lectura de archivos, si `expo-image-manipulator` conserva el EXIF al recodificar y si respeta la orientación. Se leyó el código nativo
de Android de los tres módulos en `node_modules` (SDK 58) y se decidió con lo que hace, no con lo que se supone.

## Decisión

1. **Un adaptador en `core/media` (`photo-device.ts`), el único fichero que importa los tres módulos.** Sigue la regla de `CLAUDE.md`
   (lo nativo, en `core/`; `domain/`, `hooks/` y `data/` no lo importan). No sabe qué es una foto de progreso: expone `ensureCameraAccess`,
   `pickPhoto`, `openPhotoEncoder`, `deletePhotoFile` y `openAppSettings`. Sin variante web (la web es la landing, ADR 0019).
2. **Los topes y el orden de intentos son del dominio** (`features/photos/domain/photo-rules.ts`): lado mayor 1600 px, 600 000 bytes
   (kilobytes de 1000: el tope más estricto) y calidades 0,8 · 0,7 · 0,6 · 0,5 · 0,4. `photoCapture.prepare` (capa de datos) prueba las
   calidades de mejor a peor sobre UNA sola imagen cargada (un solo decodificado) y se queda con la primera que cabe; si ninguna cabe,
   `photo_too_large` (no se ofrece «Reintentar»: repetir no lo arregla).
3. **Permisos en contexto.** La cámara se pide al pulsar «Hacer una foto», con la razón escrita en la misma pantalla. `ensureCameraAccess`
   distingue `denied` (se puede volver a preguntar) de `blocked` (el sistema ya no deja: solo desde los ajustes del móvil; la pantalla
   ofrece «Abrir ajustes»). La galería no pide ningún permiso. Una cámara sin permiso NO es un fallo: es un resultado
   (`camera_denied`/`camera_blocked`) y la pantalla lo explica y ofrece la galería.
4. **Lo que se verificó en el código nativo (Android):**
   - La galería usa `PickVisualMedia`, el selector de fotos del sistema: sin permiso de lectura. El manifiesto del módulo declara
     `READ/WRITE_EXTERNAL_STORAGE` con `maxSdkVersion=32` y `CAMERA`; **no** declara `READ_MEDIA_IMAGES`, ni la app lo añade.
   - `ImageManipulator.manipulate(uri, { maxWidth, maxHeight })` decodifica reduciendo (la foto de 12 Mpx no pasa entera por memoria) por
     Glide, que aplica la orientación EXIF; y `saveAsync` escribe con `Bitmap.compress`, que no escribe metadatos. El resultado sale
     derecho, sin ubicación ni datos de la cámara.
   - El selector, con `quality < 1`, recodifica y COPIA el EXIF (`copyExifData`): por eso se le pide `quality: 1` y se recodifica una sola
     vez con el manipulador.
   - `launchCameraAsync` pide él mismo el permiso de la cámara y, en Android 9 o anterior, también `WRITE_EXTERNAL_STORAGE`.
5. **Configuración (`app.json`).** Plugin `expo-image-picker` con `microphonePermission: false` (por defecto añade `RECORD_AUDIO`, que una
   app de fotos no necesita) y los textos de la cámara y las fotos en español (los usa iOS en M12). **No se bloquean**
   `READ/WRITE_EXTERNAL_STORAGE`: con `maxSdkVersion=32` no existen en Android 13 o posterior, en 10–12 nunca se piden en este flujo y
   bloquear `WRITE_EXTERNAL_STORAGE` rompería la cámara en Android 9 o anterior. Una prueba (`__tests__/app-config.test.ts`) lo fija.
6. **Ningún fichero con datos de salud queda suelto.** Se borra la original del selector (lleva ubicación y datos de la cámara) pase lo
   que pase, cada intento que no cabe, la foto sustituida por otra, la descartada y la que quede al salir de la pantalla (también si se
   sale mientras se prepara: la que llega tarde se borra al llegar). `deletePhotoFile` solo toca la caché de la app: una `content://`
   de la galería es de la persona y no se toca. La vista previa usa `cachePolicy="none"`: la foto solo existe en su fichero.
7. **La foto vive en la pantalla (`usePhotoCapture`), no en un almacén global**: sale de la pantalla y se borra; nada que vaciar al
   cerrar sesión. T7.2 cuelga el envío de la misma pantalla.
8. **UI.** Cuarta sección «Fotos» en «Progreso» (`PhotosPanel`, con un texto honesto de que guardarla llega con la siguiente versión) y la
   ruta `/client/photos/new` (`PhotoCaptureScreen`: dos botones, vista previa con lo que mide y pesa, «Descartar la foto»). Tres códigos
   nuevos del catálogo: `photo_unavailable` y `photo_processing_failed` (pasajeros: la prueba de la política de reintentos los incluye) y
   `photo_too_large` (no).

## Alternativas descartadas

- **`manipulateAsync`** (la API antigua): está marcada como obsoleta en SDK 58; se usa `ImageManipulator.manipulate`.
- **Bloquear los permisos de almacenamiento** para tener un manifiesto más corto: rompe la cámara en Android ≤ 9 y no quita nada en
  Android ≥ 13, donde no existen.
- **Pedir `quality` al selector** en vez de recodificar: copia el EXIF y no garantiza el tope de bytes ni de píxeles.
- **Guardar la foto en un almacén global** (Zustand): obligaría a vaciarlo al cerrar sesión y deja un fichero de salud vivo fuera de
  cualquier pantalla.
- **Guardar la foto preparada también en la galería del móvil:** necesitaría `expo-media-library` y permisos que el plan evita.

## Consecuencias y lo que falta

- **No se ha probado en un móvil.** Lo verificado es la lógica (Jest, con los módulos nativos sustituidos) y la lectura del código nativo.
  Al primer intento en el móvil hay que comprobar: que la foto sale derecha (orientación) y sin EXIF (p. ej. abriéndola con una app que
  muestre metadatos), que pesa ≤ 600 KB, que la cámara pide el permiso una sola vez y que «Abrir ajustes» abre los de la app.
- **Si la app se cierra con una foto en pantalla** (el sistema la mata, falla), el fichero se queda en la caché privada de la app
  (`allowBackup=false`) hasta que el sistema la limpie: no hay un barrido de `cache/ImageManipulator` al arrancar. Es un candidato para
  T7.2 o T9.x, cuando la foto ya tenga un ciclo de vida completo.
- **Android 9 o anterior**: `launchCameraAsync` pide él mismo `WRITE_EXTERNAL_STORAGE` además de la cámara; si se deniega, el resultado es
  `photo_unavailable` («Reintentar» vuelve a preguntar). Android 10 o posterior no lo pide.
- **Resultado perdido de Android**: el sistema puede matar la actividad mientras se hace la foto y el resultado se pierde. El módulo ofrece
  `getPendingResultAsync` para recuperarlo; no se usa todavía (habría que recuperarlo al arrancar, no solo en esta pantalla). Queda como
  mejora si se ve en el móvil.
- **Consentimiento de fotos** (`progress_photos`): no hace falta para tenerla en el móvil; lo exigirán la subida (T7.2/T9.2) y el visor
  del profesional (T7.3).
- **`FLAG_SECURE` y el bloqueo de capturas** en las pantallas de fotos son T9.12.
- **iOS** (M12): textos de permisos ya en español; el comportamiento del selector y del manipulador en iOS no se ha leído.
