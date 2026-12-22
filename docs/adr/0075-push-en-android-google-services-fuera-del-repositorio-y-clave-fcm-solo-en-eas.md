# 0075 · Push en Android: `google-services.json` fuera del repositorio y la clave FCM solo en EAS

- **Estado**: Aceptada.
- **Fecha**: 2026-12-22
- **Tarea relacionada**: T8.6 («FCM v1 + credenciales EAS + build con push», aceptación: «Notificación de prueba llega»). Sin migración ni dependencias nuevas. La aceptación
  NO está cumplida todavía: falta subir la clave de cuenta de servicio, lanzar la build y probar en el móvil (guía: [`docs/runbooks/push-android.md`](../runbooks/push-android.md)).

## Contexto

Para que Expo dé el token de un Android hace falta que la build lleve `google-services.json` (identifica la app ante Firebase); para que Expo pueda ENVIAR a través de FCM V1
hace falta, además, una clave de cuenta de servicio de Google. El usuario creó el proyecto `evocoach-caad4` con las apps `es.evocoach.dev` y `es.evocoach.staging`.

La documentación de Expo dice que `google-services.json` se puede commitear («contiene identificadores públicos») y también ofrece no hacerlo, con una variable de tipo fichero
en EAS. La clave de cuenta de servicio es secreta y debe quedar fuera de git.

## Decisión

**1. `google-services.json` NO se commitea: llega como variable de fichero `GOOGLE_SERVICES_JSON` de EAS** (en los entornos `preview` y `development`). `app.config.ts` pone
`android.googleServicesFile` con la ruta de la variable y, si no está, con un `google-services.json` de la raíz si existe (para trabajar en local); sin ninguno de los dos no pone
nada. Motivos: el fichero lleva una clave de API de Google que el escáner de secretos (gitleaks) marcaría, y commitearlo exigiría abrirle una excepción; y es la costumbre del
proyecto (la configuración por entorno vive en EAS). Cambiar de idea no toca la app: basta commitear el fichero y apuntar a él.

**2. Una build de Android en EAS sin el fichero FALLA al leer la configuración** (`EAS_BUILD=true` y `EAS_BUILD_PLATFORM=android`). Sin esto la build saldría «bien» y el fallo se vería
en el móvil, con la build ya gastada. En local y en el CI no se exige; en iOS tampoco (usa APNs, M12).

**3. Un solo proyecto de Firebase y un solo fichero para `development` y `staging`**: el fichero trae un bloque por `applicationId` y el plugin de Google elige el que coincide.
Antes de la primera build de `production` hay que dar de alta `es.evocoach` en Firebase y subir el fichero nuevo al entorno `production`; con el actual, Gradle fallaría por no
encontrar ese paquete.

**4. La clave de cuenta de servicio la sube el usuario a las credenciales de EAS** y no pasa por el repositorio ni por la configuración de la app. `.gitignore` ignora
`google-services*.json`, `GoogleService-Info.plist` y `*-firebase-adminsdk-*.json` (el nombre con el que Firebase descarga la clave).

## Opciones descartadas

- **Commitear `google-services.json`.** Permitido por Expo y más simple, pero obliga a una excepción en el escáner de secretos.
- **Sin guarda en la config.** Más corto, pero una variable mal puesta se descubre con la build instalada.

## Pruebas y límites

- `__tests__/app-config.test.ts`: 13 pruebas nuevas (precedencia variable/fichero local, ruta buscada, nada sin ninguno, fallo solo en build de Android en EAS, patrones de `.gitignore`); 17 mutantes sobre la lógica nueva de la config, los 17 muertos.
- Con el fichero real del usuario, `npx expo config --type introspect` (no escribe nada) da para `development` y `staging` su `applicationId`, el `googleServicesFile` y
  `default_notification_channel_id=default` en el manifiesto; el fichero contiene los dos paquetes.
- **NO verificado**: que la build compile con Firebase, que el dispositivo dé el token, que la clave permita enviar y que el aviso llegue. Todo eso es la prueba en el móvil.
