# 0088 · Actualizaciones sin build, con una versión nativa propia

- **Estado**: Aceptada
- **Fecha**: 2026-12-24
- **Tarea relacionada**: plan §10.4 (EAS Update). La pidió el usuario antes de gastar la siguiente build. **Módulo nativo nuevo**: `expo-updates`

## Contexto

Hay 15 builds de Android y cada corrección de un texto gastaba una y obligaba a reinstalar. Una actualización de EAS cambia el JavaScript y las imágenes de una app ya instalada, pero no su parte
nativa. Si el código nuevo usa un módulo que esa build no lleva, la app se cierra al abrirse: por eso cada actualización lleva una `runtimeVersion` y solo llega a las builds que tienen la misma.

El plan proponía calcularla con la política `fingerprint` de Expo. Al probarla, da un valor distinto con y sin `google-services.json`, que está en el servidor de EAS y no en el PC (ADR 0075). Y el código de EAS
**hace fallar la build** cuando los dos valores no coinciden.

## Decisión

**1. La versión nativa la calcula `app.config.ts`** (`resolveRuntimeVersion`): la versión de la app y un resumen de los paquetes con código nativo de `package-lock.json` y de `plugins` y `android` de `app.json`. Solo
ficheros del repositorio, así que sale igual en Windows y en EAS. Cambia sola cuando cambia algo nativo; nadie tiene que acordarse. Una prueba comprueba que cuenta todos los paquetes nativos instalados.

**2. Un canal por perfil**: `preview` y `production`. El cliente de desarrollo no escucha ninguno.

**3. Se publica con `npm run update:preview`**, que se niega si hay cambios sin guardar, si no es el último `main` o si ninguna build puede recibirla. Publicar **llega a los móviles de los testers**: necesita permiso
expreso, como una build.

**4. El arranque no espera.** Es el comportamiento por defecto: la app abre con lo que tiene, descarga en segundo plano y lo estrena la próxima vez que se abra desde cero.

**5. La caché de consultas se vacía con cada actualización.** Se descartaba al cambiar la versión de la app (ADR 0002), y una actualización no la cambia: el código nuevo podría leer datos con la forma de antes.
`readAppVersion` incluye ahora el id de la actualización.

## Consecuencias y límites

- La primera vez que se abre una actualización **sin conexión**, «Hoy» no tiene nada guardado que enseñar hasta que vuelva la red. Lo pendiente de enviar no se pierde: vive en otra base.
- Cambiar `plugins` o `android` en `app.json` también cambia la versión nativa, aunque el JavaScript fuera compatible. Se prefiere pedir una build de más a cerrar la app de alguien.
- Redibujar un icono sin cambiar su ruta no la cambia: la actualización llega y el icono sigue igual hasta la siguiente build.
- **No se puede volver atrás** a una actualización anterior a un cambio de la base local: esa versión no sabe abrir una base más nueva y no sincronizaría. Se corrige publicando otra hacia delante.
- **Fallos en Sentry**: cada uno lleva la actualización que corría (lo añade su SDK y nuestro filtro lo deja pasar). Las trazas salen sin nombres de función, como ya pasa en las builds de prueba: subir los
  _sourcemaps_ necesita el token de Sentry, que no está puesto.
- **Seguridad**: quien entre en la cuenta de Expo puede publicar código en los móviles de los testers. Las actualizaciones viajan cifradas, pero sin una firma nuestra. La cuenta necesita verificación en dos pasos.
- **Privacidad**: al abrirse, la app pregunta a Expo (EE. UU.) si hay algo nuevo; le llegan la IP y un identificador aleatorio de la instalación, nunca datos de la persona. Va en la política de privacidad (T9.1).
- Las tiendas permiten corregir y mejorar así, no cambiar para qué sirve la app.
- **No probado en un móvil ni publicado nada.** La primera build con esto es también la primera que puede recibir actualizaciones: las anteriores, no.

## Alternativas consideradas

| Alternativa                                     | Por qué no                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Política `fingerprint`                          | Con `google-services.json` solo en el servidor, la build fallaría                            |
| Política `appVersion`                           | Si alguien cambia algo nativo y olvida subir la versión, la actualización cierra la app       |
| Descargar y aplicar al arrancar, esperando      | Retrasa cada apertura, y en el gimnasio puede no haber red                                   |
| Conservar la caché y subir su versión a mano    | Un olvido deja la app leyendo datos con otra forma                                           |
