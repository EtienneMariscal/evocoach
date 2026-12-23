# 0017 · Navegación por zonas con `Stack.Protected` y una ruta ancla

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T2.8 (la prueba en un Android real queda pendiente, ver Consecuencias)

## Contexto

Hasta ahora la navegación era provisional: `AuthGate` (T2.6) sacaba de las pantallas de acceso a quien tenía sesión y
`OnboardingGate` (T2.7) llevaba al alta a quien no la había completado; la pantalla de inicio era un marcador de posición.
Faltan las zonas de cada rol y que ninguna persona pueda abrir las del otro (criterio de aceptación de T2.8: «el cliente no
puede abrir rutas de profesional»). El plan (§3.2) proponía grupos `(professional)` y `(client)` más un `(shared)` para los
detalles comunes.

Lo que dice la documentación de Expo Router 58 (leída para esta tarea): `Stack.Protected guard={…}` quita del router las
pantallas que declara cuando la guarda es falsa (ni un enlace ni `router.push` llegan a ellas) y, si la guarda se cierra
estando en una de ellas, el router saca de ahí y lleva al ancla; una ruta no debe declararse en dos sitios, y un grupo `(x)` no
forma parte de la URL, así que dos grupos con la misma ruta son la misma ruta (el router lanza «route files conflict» o,
en un enlace en frío, abre la primera por orden alfabético).

## Decisión

1. **Una sola raíz con una zona abierta cada vez.** `AppNavigator` (feature `navigation`) declara cada zona una vez y la envuelve
   en `Stack.Protected`. Qué zona está abierta lo decide `resolveAccess` (dominio puro: sesión, recuperación de contraseña,
   estado del alta y rol → `loading | error | auth | onboarding | professional | client`) y lo lee `useAppAccess`. Las zonas son
   excluyentes: con la sesión cerrada solo `auth`; sin el alta, solo `onboarding`; con el alta, solo la del rol. Mientras no se
   sabe (cargando o con error) no hay ninguna zona abierta: ante la duda nunca se abre una de datos.
2. **Directorios por rol, no grupos que compartan rutas.** `src/app/professional/` y `src/app/client/` (cada una con un
   `Stack` sin cabecera y un grupo `(tabs)` con las pestañas) en vez de `(professional)` y `(client)`. Así las URL llevan el rol
   (`/professional/clients`, `/client/plan`) y ninguna ruta puede ser de las dos zonas. Se abandona `(shared)` del plan: una
   pantalla que ambos roles necesiten (privacidad, por ejemplo) se declara en cada zona con su propia ruta que reutiliza el
   mismo componente de la feature.
3. **La ruta `/` es el ancla.** `AccessAnchor` queda siempre abierta: enseña la carga o el fallo (con «Reintentar» y «Cerrar
   sesión») y, en cuanto se sabe la zona, redirige a su inicio (`/login`, `/role`, `/professional`, `/client`). A ella vuelve la
   app cuando una guarda cierra la ruta actual (al cerrar sesión, al completar el alta) o cuando se abre un enlace a una zona
   ajena; no hace falta que ninguna pantalla sepa a dónde ir.
4. **Se retiran `AuthGate` y `OnboardingGate`.** Sus tareas pasan a la raíz: la excepción de la recuperación de contraseña (con el
   código verificado la sesión ya está abierta pero hay que quedarse en las pantallas de acceso) es
   `useIsRecoveringPassword()` de la feature de acceso, que entra en `resolveAccess`; el vaciado del borrador del alta al
   cerrar sesión o completarla es `useDiscardDraftWhenFinished()` de la feature del alta, que llama `AppNavigator` porque
   sigue montado cuando las pantallas del alta se retiran. La carga y el fallo de lectura del perfil son los de `AccessAnchor`.
5. **Pestañas vacías y ajustes provisionales.** Profesional: Panel, Clientes, Biblioteca y Ajustes. Cliente: Hoy, Plan, Progreso,
   Check-in y Ajustes. Cada pantalla es un marcador de posición con su texto (`navigation.json`) y la feature que le
   corresponde la sustituirá cambiando la importación de su ruta. Ajustes lleva «Cerrar sesión» (y, con `__DEV__`, el enlace a
   la galería) para poder cambiar de cuenta en el móvil hasta que T2.12 haga los ajustes de verdad (hecho: son
   `features/settings`, ADR 0024). La barra de pestañas va
   sin iconos (`tabBarIcon: () => null`; sin ello pinta un glifo de «icono que falta»): los iconos llegan con el sistema de
   diseño, que sigue pendiente.
6. **La guarda es de experiencia, no de seguridad.** Lo que protege los datos es la RLS (M1, probada con pgTAP). Las guardas
   evitan que una persona vea pantallas que no son suyas y que quede en una ruta que no existe para ella.
7. **Cómo se prueba.** `renderRouter` de `expo-router/testing-library` sobre el `src/app` REAL con solo el `_layout` raíz
   sustituido por uno sin `SessionGate` (`src/testing/render-app.tsx`): la sesión se fija con `useSessionStore` y el perfil con
   un `onboardingRepository` simulado. Así la prueba cubre las rutas, las pantallas y las guardas de verdad; si alguien añade
   una zona o renombra una carpeta sin declararla, falla.

## Alternativas descartadas

- **Mantener las guardas como componentes (`AuthGate`, `OnboardingGate` y una nueva por rol).** Cada zona repetiría su comprobación,
  habría un instante con la pantalla pintada antes de redirigir, y una ruta nueva sin su guarda quedaría abierta sin que nada
  avisara. Con `Stack.Protected` lo que no se declara dentro de una guarda queda a la vista en un solo fichero.
- **Grupos `(professional)` / `(client)` con rutas compartidas (`(shared)` del plan).** Ver Contexto: la ruta compartida es única
  y un enlace en frío abriría la del primer grupo por orden alfabético, aunque la persona sea del otro rol.
- **Redirigir desde cada pantalla según el rol.** Lógica de acceso repartida por todas las pantallas.

## Consecuencias

- **Enlaces profundos.** Un enlace en frío a una ruta interna (`/client/plan`, una notificación, una invitación) llega con la
  zona aún sin saberse: la ruta está cerrada, se cae al ancla y, ya sabida la zona, se va a su inicio. El destino se pierde.
  T3.2 (enlaces de invitación, ADR 0026) y T8.11 (enlaces desde notificaciones, ADR 0080) lo resuelven cada uno a su manera: el
  código se guarda en memoria, y la pulsación de un aviso la guarda el módulo nativo hasta que la atiende la zona abierta. La navegación imperativa a una zona ajena no hace nada (la persona se queda donde estaba).
- **El perfil se lee una vez por sesión** (`staleTime` infinito en `useOnboardingState`): por eso la zona no parpadea a
  «cargando» al volver a primer plano. Si un día el rol pudiera cambiar con la sesión abierta habría que invalidar esa consulta.
- **Sin red al arrancar no hay zona.** El perfil (rol y alta) solo vive en memoria, así que un arranque en frío sin conexión se
  queda en el fallo de `AccessAnchor` (reintentar o cerrar sesión) aunque la persona ya tuviera su plan en el móvil. Es herencia
  de T2.7, no de este cambio; lo resuelve T6.7 (caché de consultas persistida, hecho: ADR 0002, «Actualización (T6.7)»): con el
  perfil en la caché, `useAppAccess` da la zona al instante y la lectura de red solo lo confirma (lo restaurado se marca para volver a
  pedirse aunque el `staleTime` del perfil sea infinito).
- **Textos y diseño provisionales.** Los textos de las pestañas vacías son los del marcador de posición; el aspecto de la barra
  de pestañas espera al sistema de diseño.
- **No verificado en un Android real** (fuente grande, TalkBack, barra de pestañas con cinco entradas): las pruebas son de Jest.
- **Sigue sin arreglar** el nit de T2.7 (una doble pulsación en «Continuar» apila dos veces la misma pantalla): es del botón de
  cada paso, no de las guardas, y se trata con el resto del pulido de pantallas.
- Se actualiza el árbol de rutas de `docs/plan/evocoach-plan-v1.md` (§3.2) a los directorios por rol.

## Actualización (expo-router 58.1): el ancla navega con un efecto, no con `<Redirect>`

El SDK 58.1 pide `expo-router ~58.1.0`. Con esa versión las pruebas de navegación (`navigation`, `settings`, `invite-link`) dejaban a
quien no tenía sesión en `/` en lugar de llevarlo a `/login`; con la 58.0.35 pasaban.

- **Qué pasa.** `<Redirect>` navega dentro de `useFocusEffect`, es decir, cuando su pantalla ya está enfocada o recibe el evento
  `focus`. Cuando una guarda de `Stack.Protected` cierra la ruta en la que se estaba, el ancla (`index`) se pinta ANTES de que el estado
  del navegador la dé por enfocada: en el efecto, `navigation.isFocused()` es falso y su estado todavía lista la ruta cerrada. Con la
  58.0.35 la redirección funcionaba (no se ha inspeccionado por qué); con la 58.1.0 (la última publicada al escribir esto) el evento
  `focus` no llega después y `<Redirect>` no navega nunca.
  Las demás `<Redirect>` de la app (pantallas del alta, `VerifyCodeScreen`…) no están en ese caso y siguen funcionando.
- **Qué se hizo.** `AccessAnchor` usa un componente local, `GoTo`, que llama a `useRouter().replace(href)` en un `useEffect` con
  `[router, href]` como dependencias: navega al pintarse y cada vez que cambia el destino, sin esperar al foco. Se usa el HOOK
  `useRouter()` (memorizado) y no el `router` imperativo, que lanza «unavailable before the first render has finished» si se llama en
  el primer montaje.
- **Equivalencia (razonada, no medida en un móvil).** El ancla navega con `replace`, que la sustituye por la zona: no debería quedarse
  debajo y volver a recibir el foco con el mismo acceso, así que «al pintarse o al cambiar el destino» cubre lo que cubría «al
  recibir el foco». Si se viera lo contrario en un móvil, habría que añadir el foco como segundo disparador. `AccessAnchor.test.tsx` fija el contrato:
  un `replace` por destino, otro al cambiar de zona y ninguno mientras carga o falla.
- **No verificado en un móvil**: solo hay pruebas de Jest con la app real. A mirar: arranque en frío con y sin sesión, cerrar sesión
  desde Ajustes, completar el alta y abrir el enlace `evocoach-development://invite/7K3M9Q2X`.
- **Otras `<Redirect>`**: si alguna se queda sin navegar en un móvil con la 58.1, la solución es la misma (`GoTo` o un efecto con
  `useRouter`).
