# 0087 · Las fotos de progreso no se pueden capturar

- **Estado**: Aceptada
- **Fecha**: 2026-12-24
- **Tarea relacionada**: T9.12 (plan §13, M9; aceptación: «Captura de pantalla bloqueada en fotos»). Sin migración. **Módulo nativo nuevo**: `expo-screen-capture`

## Contexto

El profesional solo ve una foto con vínculo, con permiso y dejando constancia (ADR 0062), pero podía hacer una captura y quedársela. Eso no se puede deshacer aunque el cliente retire el permiso (ADR 0083).
De la tarea quedaba esto: `allowBackup=false` ya estaba desde el ADR 0009.

## Decisión

**1. Lo pide quien pinta la foto, no cada pantalla.** `PhotoFrame` (galería, foto abierta, comparador y visor del profesional) y la vista previa de una foto nueva llaman a `usePreventScreenCapture`. Una
pantalla nueva que enseñe fotos queda cubierta sin acordarse. Solo cuenta la pantalla que está delante: «Progreso» sigue montada al cambiar de pestaña, y el resto de la app se puede capturar.

**2. Un adaptador propio** (`core/media/screen-capture.ts`) en vez del _hook_ del paquete. Cada activación tiene su clave, así que cerrar una foto no quita el bloqueo de otra. Y se levanta medio segundo
después de salir, porque la foto aún se ve durante la animación.

**3. Se quita `READ_MEDIA_IMAGES`** (`android.blockedPermissions`). El paquete lo añade para DETECTAR capturas en Android 13, cosa que la app no hace, y Google Play pide justificarlo. `DETECT_SCREEN_CAPTURE` se
queda: el paquete registra su aviso al cargarse y sin ese permiso la app se cerraría al arrancar en Android 14 o posterior. No se le pregunta a nadie.

**4. Si el móvil no puede bloquear, la foto se enseña igual** y se registra (`media.capture_block_failed`).

## Consecuencias y límites

- También vale para el cliente con sus propias fotos: Android bloquea la ventana, no distingue quién mira. Es lo que pide el plan.
- En «apps recientes» la miniatura sale en blanco mientras hay una foto delante.
- **No impide hacer una foto a la pantalla con otro móvil.** Reduce las copias; no las hace imposibles.
- En Android 14 o posterior, el sistema puede decir que la app ha detectado una captura hecha en cualquier otra pantalla. La app no hace nada con ello ni lo guarda.
- Un cliente de desarrollo compilado antes de esto no arranca con este código: necesita la build nueva.
- **No probado en un móvil.** En Jest el módulo está simulado. Al probarlo, una captura por `adb` de una foto debe salir en negro.
- El bloqueo con huella, que el plan marca como opcional, no se hace.

## Alternativas consideradas

| Alternativa                                      | Por qué no                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Bloquear toda la app                             | Impediría a la gente compartir su dieta o pedir ayuda con una captura                     |
| `usePreventScreenCapture` del paquete, sin más   | Con la misma clave, desmontar una foto quita el bloqueo de las demás; y no mira el foco   |
| Avisar al cliente cuando el profesional captura  | Exige detectar capturas (el permiso que se quita) y no evita la copia                     |
