# 0082 · Retirar el permiso de los datos de salud termina el vínculo

- **Estado**: Aceptada. Pendiente de validar con el abogado (T0.14, `docs/legal/t0-14-consulta-gestoria.md` §5.12).
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T9.2 («Pantalla de consentimientos granulares (onboarding + ajustes)», aceptación: «Sin casillas premarcadas; retirada efectiva»). Migración 035, sin
  dependencias ni módulos nativos nuevos. **No probado en un móvil.**

## Contexto

El alta ya pide cada consentimiento por separado y sin nada marcado (ADR 0016). Faltaban dos cosas: un sitio donde cambiarlos después y que retirarlos sirviera de algo. El de las fotos ya
tenía efecto en la base (el profesional deja de leerlas, migración 011), pero retirar el de los **datos de salud** solo añadía una fila: el profesional seguía viéndolo todo y el cliente seguía
registrando. Ese consentimiento es la base legal del tratamiento (art. 9.2.a del RGPD, plan §7.1).

## Decisión

**1. Retirarlo termina el vínculo, en la misma transacción.** Lo eligió el usuario. `record_consent('health_data', false)` llama a `private.end_link`:
el profesional pierde al instante todo el acceso y el plan activo se archiva, igual que con «Dejar a mi profesional» (ADR 0028). Se apoya en `my_client_ids()`, que ya decide todas las
lecturas del profesional: no hay una lista de tablas de la que olvidarse.

**2. Sin el permiso no se guardan más datos de salud ni se crea otro vínculo.** Lo impone la base, no la pantalla:

| Qué                                                     | Cómo                                                                             |
| ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Canjear un código, o completar el alta de cliente       | trigger en `client_links` (cualquier fila que no nazca terminada)                |
| Peso y medidas (crear y corregir)                       | trigger en `body_measurements`                                                   |
| Fotos (la fila)                                         | trigger en `progress_photos`                                                     |
| Comidas, entrenos y check-ins                           | nada nuevo: dependen de un plan activo o del vínculo, que ya no existen          |

El error es `consent_missing`, que ya estaba en el catálogo. Una invitación rechazada así **no se gasta**.

**3. Lo que ya estaba guardado sigue en la cuenta.** Retirar el permiso no es pedir el borrado (art. 17): el cliente lo sigue leyendo y puede borrarlo. Borrar la cuenta es T9.4.

**4. Volver a darlo no recupera el vínculo.** Deja registrar y canjear otra vez, pero hace falta otro código.

**5. «Retirado» es que la última respuesta sea «no».** No tener ninguna no cuenta: el alta guarda el consentimiento antes de fijar el rol, así que un cliente sin respuesta solo existe en los
datos de prueba. _Cambiado por el ADR 0096 (migración 044): lo garantizaba la app y no la base; ahora hace falta que la última respuesta sea «sí»._

**6. La pantalla.** «Privacidad», desde los ajustes de las dos zonas: una tarjeta por finalidad con el texto que se aceptó en el alta, lo que se dijo y cuándo, y un botón que dice lo que hace. Son
botones y no casillas: el cambio vale al pulsarlo, sin un «Guardar» aparte. Un toque basta en los dos sentidos (retirar tiene que ser tan fácil como dar, art. 7.3), **salvo** los datos de salud, que
avisan antes de lo que va a pasar porque no se deshace. Los términos y la política salen como información: dejar de aceptarlos es borrar la cuenta. El profesional solo ve el uso de la app; los
otros dos permisos son de sus clientes. _Cambiado por el ADR 0112: el del uso de la app ya no se pide, así que el profesional solo ve lo que aceptó._

**7. Un aviso en vez de un formulario inútil.** `HealthConsentGate` envuelve las cuatro rutas del cliente que la base rechazaría (código, peso, medidas y fotos): dice por qué y lleva a los permisos.
Es una ayuda, no la guarda: si aún no se sabe (cargando o sin red), sale la pantalla de siempre. Lo une cada ruta porque `privacy` ya importa de `links` y de `photos` (sería un ciclo).

**8. Un cambio solo vale para la cuenta que lo pidió.** El servidor actúa sobre la sesión del momento, y un aviso con «Reintentar» no caduca: con otra cuenta ya abierta en el mismo móvil, pulsarlo
habría retirado el permiso de esa otra persona. Ahora cada cambio lleva su cuenta y no se envía si ya no es la que tiene la sesión. Además, `AppNavigator` cierra cualquier aviso con «Reintentar» al
irse la cuenta, en toda la app (`useDismissRetryOnAccountChange`).

## Consecuencias y límites

- Un peso o una medida que estuviera en la cola del móvil al retirar el permiso se rechaza y aparece en «Pendiente de sincronizar» con su motivo; tras volver a darlo se puede reintentar.
- Dar o retirar un permiso necesita conexión: no pasa por la cola. Sin red, el aviso lo dice y ofrece repetir.
- Una URL de foto ya firmada sigue valiendo hasta 60 segundos (migración 011).
- El archivo de una foto subido a Storage por fuera de la app no tendría fila: lo barrerá T9.5.
- `client_profiles` (altura, fecha de nacimiento, objetivo) no tiene trigger: la app todavía no escribe esos campos. Quien lo haga debe añadirlo.
- Un cliente que retiró el permiso **antes** de la migración 035 conserva el vínculo hasta que lo repita. Hasta ahora la app no ofrecía retirarlo, así que no debería haber ninguno.
- El permiso de medir el uso solo se guardaba, porque la app no mide nada. Dejó de pedirse en el ADR 0112.
- El profesional no recibe un aviso: ve que el cliente ya no está, como cuando le dejan. No se le dice el motivo.
- Los textos y `POLICY_VERSION` siguen siendo provisionales hasta T9.1.

## Alternativas consideradas

| Alternativa                                              | Por qué no                                                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Pausar: conservar el vínculo y ocultar los datos         | Añade un tercer estado a todas las políticas y a las pantallas de los dos; un profesional sin datos ni plan no puede trabajar  |
| Solo impedir registros nuevos                            | El profesional seguiría viendo lo anterior sin base legal para ello                                                            |
| Añadir `has_consent('health_data')` a cada política      | Habría que cambiar todas las políticas y RPC de lectura, y no olvidar ninguna; `my_client_ids()` ya lo da hecho                          |
| Comprobarlo solo en la app                               | Una versión antigua o la cola del móvil seguirían guardando                                                                    |

## Verificación

pgTAP `047_withdraw_health_consent` (66 pruebas) y 25 mutantes SQL, todos detectados. Con dos sesiones reales a la vez en la base local, canje contra retirada y alta contra retirada, en los dos
órdenes: nunca queda un vínculo activo con el permiso retirado, y no hay bloqueos mutuos. En la app, pruebas del dominio, del repositorio y de las pantallas con la navegación real, con mutantes.
