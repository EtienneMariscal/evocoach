# 0092 · El cliente ve quién ha abierto sus datos

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T9.7 («`log_client_access` + vista "Quién ha accedido a mis datos"», aceptación: «Aparecen accesos del profesional»). Migración 041, feature `access`. Sin dependencias ni
  módulos nativos.

## Contexto

La tabla `access_logs` existe desde T1.10, pero solo la escribía `photo-access` al dar una foto (ADR 0060), y nadie la enseñaba. Los ADR 0060, 0062, 0067 y 0070 dejaron para esta tarea la ficha, los
check-ins y el Panel. Postgres no puede anotar un `select`: para saber que alguien ha mirado algo, tiene que decirlo la app.

## Decisión

**1. Qué se anota.**

| El profesional abre                  | Acción              | Quién lo anota                          |
| ------------------------------------ | ------------------- | --------------------------------------- |
| La ficha de un cliente               | `view_client`       | La app, al tener los datos en pantalla  |
| La pestaña «Seguimiento»             | `view_measurements` | La app                                  |
| Un check-in                          | `view_checkin`      | La app, con el id del check-in          |
| Una foto                             | `view_photo`        | `photo-access`, antes de darla (como antes) |
| El Panel, la lista o la bandeja      | Nada                | —                                       |

Desde el ADR 0108 el resumen de la ficha enseña también peso, medidas, entrenos y el último check-in: abrirla anota `view_client`, `view_measurements` y, si llegan sus respuestas, `view_checkin`. La pestaña se llama «Progreso».

**2. El Panel no cuenta.** Es la primera pantalla del profesional: anotarlo pondría una fila en cada cliente cada vez que abre la app, y taparía lo que importa. La pantalla del cliente lo dice.

**3. Lo mismo, como mucho una vez por hora.** Volver a una pestaña no es otro acceso. Lo decide el servidor, así que la app llama cada vez que la pantalla recupera el foco y no lleva cuentas. Las fotos
se anotan siempre.

**4. Solo se anota lo que se puede abrir.** `log_client_access` exige un vínculo activo y, para un check-in, que sea de ese cliente y que quien llama pueda leerlo. Una foto no se puede anotar por aquí.

**5. Anotar no estorba.** Si falla, el profesional sigue viendo la ficha y no recibe un aviso; se reintenta, sin red espera a que vuelva, y un fallo definitivo queda en el registro de la app
(`access.log_failed`). Si mientras espera entra otra cuenta, no se manda.

**6. El cliente lo lee con una función.** `my_access_logs()` da los 100 más recientes con el nombre de quien accedió, también si ya no es su profesional: el cliente no puede leer el perfil de nadie. Si esa
cuenta ya no existe, el acceso sigue ahí, «Un profesional que ya no tiene cuenta». Un tipo de acceso que la app no conozca se enseña como «Vio otros datos tuyos».

## Consecuencias y límites

- **No es una prueba de todos los accesos.** Quien use la API sin la app no deja rastro (salvo en las fotos), y se pierde lo que quede por mandar si se cierra la app sin red. Los textos no prometen lo
  contrario, y no deben hacerlo los legales (T9.1).
- La primera vez que se abra la app con esta versión la lista solo tendrá fotos: lo anterior no se anotó.
- La lista no dice qué check-in ni qué foto. Los accesos anteriores a los 100 están en la copia de los datos (ADR 0091).
- Un acceso se guarda 12 meses (ADR 0093).
- Una pantalla nueva del profesional que enseñe datos de un cliente llama a `useLogClientAccess`.

## Alternativas consideradas

| Alternativa                                          | Por qué no                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Leer la ficha por una función que anote al leer      | Obligaría a rehacer con funciones todas las lecturas del profesional, que hoy son consultas con RLS |
| No enseñar la ficha hasta que quede anotada          | Un fallo del registro dejaría al profesional sin trabajar                                        |
| Una fila por cliente al abrir el Panel               | Cientos de filas al día que no dicen nada                                                        |
| Quitar las repeticiones en la app                    | Se pierde la cuenta al cerrarla, y con dos móviles no sirve                                      |
| Dar permiso al cliente para leer el perfil de quien accedió | Vería más que el nombre, y perdería el nombre al terminar el vínculo                       |
