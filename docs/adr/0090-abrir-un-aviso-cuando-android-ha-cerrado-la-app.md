# 0090 · Abrir un aviso o un enlace cuando Android ha cerrado la app

- **Estado**: Aceptada
- **Fecha**: 2026-12-26
- **Tarea relacionada**: T8.11 (ADR 0080) y T3.2 (ADR 0026). Fallo visto en la prueba en el móvil del 2026-12-25. **Cambia la parte nativa**: necesita una build

## Contexto

Android cierra las apps que llevan un rato en segundo plano para liberar memoria, pero conserva su sitio en «recientes». Al tocar un aviso (o un enlace de invitación) en ese estado, la app se abría en su pantalla
inicial y no en la del aviso. Con la app abierta, o cerrada del todo, funcionaba.

Leído en el código de Expo 58:

1. Android vuelve a crear la actividad con el `Intent` **antiguo** y entrega el nuevo enseguida, en `onNewIntent`.
2. `expo-updates` (ADR 0088) hace esperar al arranque mientras decide qué versión cargar. Durante esa espera, `ReactActivityDelegateWrapper.onNewIntent` devuelve `false` sin avisar a nadie: el aviso se pierde.
3. Aunque no hubiera espera, React Native lee el enlace inicial de `activity.intent`, que sigue siendo el antiguo.
4. Si la app se había abierto con un aviso, el `Intent` antiguo es ese aviso. `expo-notifications` guarda solo la primera pulsación pendiente: abriría la pantalla del viejo y descartaría la del nuevo.

No está corregido en la última versión publicada de Expo 58.

## Decisión

Un plugin propio, `plugins/with-relaunch-intent.cjs`, que al generar el proyecto Android:

1. Pone `EX_UPDATES_ANDROID_DELAY_LOAD_APP=false`, la opción que `expo-updates` ofrece para quitar esa espera.
2. Guarda el `Intent` nuevo (`setIntent`) en `onNewIntent`.
3. Si la actividad se vuelve a crear (`savedInstanceState != null`), olvida el `Intent` antiguo antes de que Expo lo lea: ya se atendió.

Si la plantilla de Expo cambia y el plugin no encuentra su sitio, **la build falla** en vez de perder el arreglo en silencio. Una prueba comprueba que Expo sigue teniendo el problema: cuando falle, toca ver si el
plugin sobra.

La versión nativa (`resolveRuntimeVersion`) cuenta ahora también el **contenido** de los plugins propios: cambian el código nativo sin que cambie su ruta en `app.json`.

## Consecuencias y límites

- **Cambia la versión nativa.** Las actualizaciones publicadas desde que se fusione esto ya no llegan a la build `337f0088`: antes de fusionarlo conviene publicar lo que tenga que llegarle.
- El hilo principal espera a que `expo-updates` elija la versión, como hacía antes de existir la opción. No usa la red (la descarga sigue en segundo plano, ADR 0088): solo lee su base local. Expo añadió la
  espera para evitar avisos de «la app no responde» en móviles lentos; si aparecen en Sentry o en Play Console, hay que volver aquí.
- El punto 3 debería resolver también lo que el ADR 0080 dejó sin comprobar: que volver desde «recientes» repitiera la pantalla de un aviso ya atendido.
- El cliente de desarrollo olvida a qué servidor estaba conectado si Android lo cierra: se vuelve a elegir en su lista.
- **No se ha compilado ni probado en un móvil.** Está comprobado el código que genera sobre la plantilla real, no su comportamiento. Los pasos están en `docs/runbooks/push-android.md` §6.

## Alternativas consideradas

| Alternativa                                              | Por qué no                                                                                          |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Conservar la espera y entregar el aviso desde `MainActivity` | Depende de clases internas de `expo-notifications` y `expo-linking`, y habría que saber si Expo ya lo entregó |
| Parchear `node_modules` (`patch-package`)                | Dependencia nueva y un parche que rehacer en cada subida de Expo                                    |
| Esperar a que lo arregle Expo                            | Los avisos son la forma de volver a la app, y casi siempre llegan con la app cerrada por Android    |
| Quitar `expo-updates`                                    | Volvería a costar una build cada corrección                                                         |
