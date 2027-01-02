# 0016 · Alta por rol con un solo envío y consentimientos antes del rol

- **Estado**: Aceptada
- **Fecha**: 2026-12-02
- **Tarea relacionada**: T2.7 (los textos legales definitivos llegan con T9.1 y la prueba en un Android real queda pendiente, ver
  Consecuencias)

## Contexto

Tras verificar el correo (T2.6) la cuenta existe pero `profiles.role` es `null`. La base de datos ya tiene lo necesario
(migraciones 007 y 011): `complete_onboarding` fija el rol UNA vez, rellena el perfil y, para un cliente, canjea el código de
invitación; `record_consent` guarda cada consentimiento (idempotente, pero cuenta para el tope de 30 por hora);
`preview_invitation` dice quién invita sin canjear (comparte con el canje el tope de 10 intentos por hora y 30 al día,
aciertos incluidos: el alta de un cliente gasta dos). Lo que falta es la app: elegir el rol,
pedir los datos de cada rol, el código del cliente y los consentimientos (RGPD art. 9: el cliente da el consentimiento
explícito de salud).

## Decisión

1. **Un solo envío, al final.** La persona rellena cuatro pantallas (rol → datos → [código del cliente] → consentimientos) y
   hasta pulsar «Completar el alta» no se escribe nada en el servidor, salvo la vista previa del código. El borrador vive en
   memoria (`useOnboardingDraft`, Zustand) y NUNCA en disco: lleva el nombre y el código de invitación. Si la app se reinicia a
   mitad se vuelve a empezar por el rol, que son tres pantallas.
2. **Consentimientos primero, `complete_onboarding` el último.** Fijar el rol es el punto sin retorno: va el último para que un
   fallo antes deje la cuenta sin rol y se pueda repetir entero. Cada finalidad se registra una vez por valor (el borrador
   recuerda lo ya registrado): reintentar no gasta el tope de `record_consent`, y si la persona cambia una elección ya
   registrada se vuelve a registrar con el valor nuevo. Un fallo registrando un consentimiento detiene el envío. Efecto
   secundario aceptado: si después falla el canje del código, quedan consentimientos registrados de una cuenta sin rol; son de la
   propia persona y se reutilizan al reintentar.
3. **Qué se pide, por rol** (`consentsFor`), sin casillas premarcadas:
   - profesional: `terms` y `privacy_policy` (obligatorios), `analytics` (opcional);
   - cliente: `terms`, `privacy_policy` y `health_data` (obligatorios), `progress_photos` y `analytics` (opcionales).

   _Cambiado por el ADR 0112: `analytics` ya no se pide a nadie, y al profesional no le queda ninguno opcional._

   De las opcionales se registra también el «no»: queda constancia de que se preguntó. `POLICY_VERSION` es `0.1` y los textos
   son PROVISIONALES hasta T9.1 (con revisión legal); al publicarlos se sube la versión y `record_consent` guarda una fila
   nueva por finalidad. `record_consent` aún no recibe `text_hash`.

4. **Zona horaria**: se envía la del dispositivo (`Intl`), porque los `cron` de check-ins usan la del perfil. Si la base de datos
   la rechaza (`invalid_onboarding`: se valida contra `pg_timezone_names`) se reintenta una vez sin ella y manda la de por
   defecto (`Europe/Madrid`): no se bloquea un alta por un dato que se puede corregir después.
5. **Errores**: `mapSupabaseError` (errores de PostgREST) y `mapResultError` (el `{ ok: false, error }` de las RPC), que desde
   T2.9 sustituyen a `classifyRpcError` y `classifyResultError` (ADR 0018), los traducen a códigos de la app (`errors:<código>`). NUNCA se enseña ni se guarda el mensaje del servidor: el de una restricción
   incumplida repite la fila entera, con el nombre (comprobado contra Supabase local). Un mensaje desconocido es `unknown`, y
   los mensajes se buscan en un `Map` para que uno llamado «constructor» no coincida con algo heredado de `Object`.
6. **TanStack Query entra de forma mínima**: `QueryClientProvider` en la raíz y un `useQuery` para el estado del alta (clave por
   usuario, `staleTime` infinito porque el rol no cambia una vez fijado, reintenta solo los fallos de red). La configuración
   completa (claves, `onlineManager`, persistencia) es de T2.11.
7. **Puerta `OnboardingGate`** (provisional; T2.8 la sustituyó por la navegación por zonas del [ADR 0017](0017-navegacion-por-rol.md),
   donde el vaciado del borrador es `useDiscardDraftWhenFinished`) con dos modos: `flow`
   guarda las pantallas del alta (quien ya la completó va a `/`, sin sesión va a `/login`) y `app` guarda el resto (sin alta va a
   `/role`). Lee `role` y `onboarding_completed_at` de `profiles` bajo RLS. El borrador lo vacía LA PUERTA al ver «hecho» o
   «sin sesión», no el envío: vaciarlo antes mandaría un instante a `/role`, porque el estado de la consulta se notifica un
   instante después del almacén. Si otro dispositivo ya completó el alta (`already_onboarded`) se invalida la consulta y la
   puerta saca a la persona sola.
8. **Validación en el cliente con Zod** y mensajes que son CÓDIGOS de validación (`onboarding:validation.<código>`), no textos.
   El nombre se valida como la base de datos: 1 a 120 caracteres (se cuentan caracteres, no unidades UTF-16) y sin caracteres de
   control ni invisibles. Se comprueba por código de carácter y no con una expresión regular: los separadores de línea (U+2028) y
   los invisibles no sobreviven escritos en el fuente. La base de datos sigue siendo la que manda.
9. **Código de invitación**: se normaliza como lo lee el servidor (sin espacios ni guiones, mayúsculas, lectura de Crockford: I y
   L son 1, O es 0) y se comprueba con `preview_invitation` ANTES de seguir, para enseñar quién invita y que la persona lo
   confirme. El canje real ocurre en `complete_onboarding`; si ahí falla (caducado, usado) la pantalla ofrece cambiar de código.
10. **Primitiva `Checkbox`** en `src/ui/primitives` (rol `checkbox`, estado marcado por relleno Y marca, fila entera como objetivo
    táctil de 48 dp, explicación como pista de accesibilidad), con su sección en la galería.

## Consecuencias

- **Textos legales provisionales**: los consentimientos explican la finalidad pero no enlazan a documentos (no existen hasta T9.1).
  Antes de la beta con personas reales hay que publicar los textos, subir `POLICY_VERSION` y revisar el wording con la gestoría
  (T0.14).
- Retirar un consentimiento después es una fila nueva con `granted = false`; esta tarea solo lo da. Se hace en Ajustes → Privacidad desde T9.2, y retirar
  el de los datos de salud termina el vínculo (ADR 0082).
- **No probado en un Android real**: ni con fuente grande ni con TalkBack (regla de «una vez por hito»); lo cubren las pruebas de
  RNTL con roles y estados de accesibilidad.
- El alta completa depende de que la sesión siga viva: si caduca a mitad, el envío devuelve `auth` y el texto lleva a iniciar
  sesión otra vez (el borrador sobrevive en memoria mientras la app siga abierta).
- No hay forma de cambiar de rol, por diseño: se fija una vez en el servidor (trigger de inmutabilidad, migración 002).
- La puerta lee el perfil en cada arranque en frío; sin red muestra el error con «Reintentar» y «Cerrar sesión». Es el precio de
  no confiar en un dato local para decidir el rol.
- `useOnboardingState` ya expone el rol que T2.8 necesita para la navegación por rol.

## Alternativas descartadas

| Opción                                                   | Por qué no                                                                                                                   |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Fijar el rol al elegirlo (una llamada por pantalla)      | Un cliente sin código válido ya tendría el rol fijado y no se puede deshacer; un abandono dejaría cuentas a medias.           |
| Registrar los consentimientos después de fijar el rol    | Un fallo dejaría a una persona con rol y sin consentimiento: o se bloquea con otra pantalla o se usa la app sin él.           |
| Guardar el borrador en disco                             | Lleva datos personales y el código de invitación; reiniciar a mitad es raro y cuesta tres pantallas.                          |
| Una expresión regular para los caracteres invisibles     | Los separadores de línea escritos en el fuente rompen la línea (y los invisibles se pierden al editar): mejor por código.     |
| Mostrar el mensaje del servidor cuando un dato no vale   | El mensaje de una restricción repite la fila entera, con el nombre de la persona.                                             |
| Formulario único con todos los pasos                     | Con fuente grande y teclado abierto una pantalla larga se vuelve inmanejable; los pasos cortos aguantan mejor el accesible.   |
