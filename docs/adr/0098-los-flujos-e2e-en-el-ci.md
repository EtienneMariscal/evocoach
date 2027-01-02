# 0098 · Los flujos E2E, cada noche en el CI

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T10.4 («Suite E2E completa en CI», aceptación: «6–8 flujos estables»). Sin migración, sin dependencias de `npm` y sin builds de EAS.

## Contexto

Los seis flujos de Maestro (ADR 0025) se escribieron con la documentación delante y **ninguno se había ejecutado nunca**: hacían falta Maestro, un móvil conectado y una app instalada. Una prueba de Jest vigila que
sus textos y sus `testID` existan, pero no que el recorrido funcione. De los ocho recorridos del plan (§9.3) faltaban dos: crear una cuenta con el código del correo, y llevarse los datos y borrarla.

El plan (§9.3) proponía EAS Workflows o Maestro Cloud. Los dos gastan cuota de una cuenta (hay 15 builds de Android al mes) o cuestan dinero.

## Decisión

**1. Todo en GitHub Actions (`.github/workflows/e2e.yml`).** El repositorio es público, así que las máquinas de GitHub son gratis, y sus emuladores de Android van acelerados. Un job compila la app una vez y otro por
flujo la prueba, todos a la vez, **cada uno con su base recién sembrada y su emulador**: ninguno depende de lo que dejó otro y un fallo no esconde los demás.

**2. Una app solo para esto (`E2E_BUILD=1`, `e2e/ci/build-app.sh`).** Es la variante `development`, la del `appId` de los flujos, compilada en modo `release`: el mismo código minificado que llega a un móvil y sin el
lanzador del cliente de desarrollo. Se diferencia en dos cosas:

- Permite `http` (`plugins/with-local-http.cjs`), que Android prohíbe en una `release`: Supabase local no tiene `https`.
- No busca actualizaciones (ADR 0088), para no depender de internet.

`app.config.ts` rechaza `E2E_BUILD` en cualquier otra variante y en EAS: no puede acabar en una app que se instale. Tampoco cambia la versión nativa de las demás.

**3. El emulador llama a su máquina por `10.0.2.2`.** Eso pasa por su red simulada, y el modo avión la corta. El flujo sin conexión, que en un móvil por USB exigía una Wi-Fi compartida, aquí corre como los demás.

**4. Cuándo corre**: cada noche, a mano, y en los PR que tocan los flujos o cómo se compila la app. En todos los PR no: son unos 11 minutos, y 25 si hay que compilar la app, que es cada vez que cambia su código. Una prueba exige que el workflow lance todos los flujos de `e2e/`.

**5. Sin reintentos.** Si un flujo falla una de cada diez noches, hay que verlo. Cada pasada deja 7 días las capturas, el registro de Maestro y el del emulador. Solo hay datos de la semilla.

**6. Nada de terceros sin fijar.** Maestro va por versión y huella SHA-256 y la acción del emulador por su commit. El workflow no lleva ningún secreto.

**7. Los dos que faltaban.** `sign-up.yaml` lee el código en el buzón local (Maestro ejecuta su JavaScript en la máquina, no en el móvil). `leave-account.yaml` prepara la copia de los datos con la función de verdad, pide
el borrado, comprueba que la app solo deja cancelarlo y lo cancela.

## Lo que encontró

**En la app, nada que arreglar.** Los seis flujos que ya estaban escritos funcionaron con cambios solo en los propios flujos, y ninguno dejó un error de JavaScript. De paso queda comprobado, en un emulador, lo que
seguía «sin probar en un móvil» desde M6: la cola cifrada sobrevive a cerrar la app a lo bruto, y al volver la red se envía sola.

En los flujos:

- **`tapOn` no desplaza.** «Ajustes» creció y «Cerrar sesión» quedó varias pantallas más abajo.
- **Android recorta lo que asoma por el borde y Maestro lo da por visible entero.** El toque de «Terminar entreno» cayó en la barra del sistema. Por eso cada `scrollUntilVisible` centra el elemento, y una prueba lo exige.
- **El teclado tapa los campos de abajo** de un formulario largo: se quita tras cada uno.
- **Un buscador contiene el texto que se busca**: con el nombre entero escrito, el flujo tocaba el propio campo.

**En el CI, un fallo intermitente que ya había costado una pasada de `db-check`**: Supabase usa el puerto 54322, que está en el rango que Linux reparte a las conexiones salientes. Si una lo coge antes, la base no arranca. Los
tres jobs que la levantan reservan ahora esos puertos y cierran la conexión que ya tuviera uno de ellos de antes, porque reservarlos no la quita.

**Estabilidad**: con todo lo anterior arreglado, cada flujo se repitió cinco veces en máquinas distintas: 40 de 40 en verde.

## Consecuencias y límites

- **Un cambio de pantalla puede romper un flujo sin que su PR lo vea**: se sabrá esa noche. Quien toque una pantalla por la que pasan puede lanzarlos a mano en su rama.
- GitHub avisa por correo de una noche fallida a quien tocó por última vez el horario del workflow. Y apaga los horarios de un repositorio público tras 60 días sin actividad.
- **Es un emulador (Android 13, sin servicios de Google)**, no un móvil: no prueba avisos, cámara, rendimiento ni las rarezas de cada fabricante.
- No comprueba la app que se publica, sino otra compilada igual con `http` permitido.

## Alternativas consideradas

| Alternativa                                          | Por qué no                                                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| EAS Workflows o Maestro Cloud (la del plan)          | Gastan cuota o dinero, y la app tendría que llegar a un Supabase que no fuera el de la propia máquina   |
| Todos los flujos seguidos en un solo emulador        | Media hora en vez de once minutos, y el primero que falla ensucia a los demás                           |
| La app de depuración, que ya permite `http`          | Abre el lanzador del cliente de desarrollo y no es el código minificado que se instala                  |
| Pasarlos en todos los PR y hacerlos obligatorios     | Casi media hora más por PR. Se puede decidir cuando lleven unas semanas en verde                        |
| Reintentar los que fallen                            | Taparía los intermitentes, que son los que hay que encontrar                                           |
