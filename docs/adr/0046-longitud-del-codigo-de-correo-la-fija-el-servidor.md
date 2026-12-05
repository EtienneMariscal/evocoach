# 0046 · La longitud del código de correo la fija el servidor, no la app

- **Estado**: Aceptada
- **Fecha**: 2026-12-05
- **Tarea relacionada**: arreglo sobre T2.6 (alta y recuperación por código, [ADR 0015](0015-acceso-por-codigo-de-correo.md)); aparece al probar la build `preview` contra `staging`
- **Sustituye**: solo la cifra «6 dígitos» de la decisión 1 del ADR 0015; el resto de ese ADR sigue vigente

## Contexto

El ADR 0015 fijó un código de **6 dígitos** porque así lo configura el Supabase local (`auth.email.otp_length = 6` en
`supabase/config.jsonc`), y la app lo copió como constante: el esquema exigía `^\d{6}$` y el campo tenía `maxLength = 6`.

Al probar la build `preview` en un Android real contra el proyecto alojado `staging-evocoach`, el correo de verificación
llegó con un código de **8 dígitos**. Supabase alojado manda por defecto 8, y su panel (Authentication → Providers → Email →
«Email OTP Length») lo deja entre **6 y 10**; los ajustes de `config.jsonc` solo se aplican al entorno local, no al proyecto
alojado. Resultado: el campo cortaba el código a 6 caracteres y el esquema rechazaba cualquier código de otra longitud, así
que una cuenta nueva no se podía verificar (y la recuperación de contraseña tenía el mismo fallo). Las pruebas no lo vieron
porque solo ejercitaban el valor local.

## Decisión

1. **La longitud del código la decide el servidor**, no la app. El cliente solo comprueba el FORMATO: entre `OTP_MIN_LENGTH`
   (6) y `OTP_MAX_LENGTH` (10) dígitos, el rango que admite Supabase. El campo admite hasta `OTP_MAX_LENGTH` y las pantallas
   dejan de prometer una cifra («recibirás un código por correo»). Quien valida el código real es el servidor: uno de longitud
   o valor equivocado devuelve `invalid_code` como siempre.
2. **Cada entorno puede tener su longitud** (local 6; alojado, la del panel) sin tocar la app ni publicar otra build. Una prueba
   usa códigos de 8 dígitos en la verificación del alta y en la recuperación para que no vuelva a regresar.
3. **Configuración alojada (fuera del código)**: lo coherente con local es poner «Email OTP Length» a 6 en `staging` y
   `producción`, pero NO es necesario para que la app funcione. Es un ajuste de Auth del proyecto alojado: no lo cubre la
   autorización durable de migraciones y se hace con permiso expreso o a mano en el panel.

## Consecuencias

- Una build ya instalada con el comportamiento antiguo (la `preview` del 2026-12-05 y anteriores) **sigue sin aceptar códigos
  de 8 dígitos**: hace falta una build nueva con este cambio, o bien bajar «Email OTP Length» a 6 en el panel de `staging`
  mientras tanto. Para no bloquear pruebas, una cuenta sin verificar se puede confirmar a mano en `auth.users`
  (`email_confirmed_at`), solo en `staging`.
- Las plantillas de correo (`confirmation.html`, `recovery.html`) con `{{ .Token }}` no se han aplicado a propósito al proyecto
  alojado (ADR 0015, Consecuencias). El correo de la prueba sí traía un código de 8 dígitos, pero qué plantilla usa hoy `staging`
  no se ha comprobado: sigue pendiente.
- Las otras pruebas que escriben un código de 6 dígitos siguen valiendo: 6 está dentro del rango.
- Un rango en vez de una cifra deja pasar un código de 7 o 9 dígitos mal escrito hasta el servidor, que lo rechaza (un intento
  más contra el límite de verificaciones, que es del servidor). Es el precio de no acoplar la app a un ajuste del panel.

## Alternativas descartadas

| Opción                                                      | Por qué no                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Fijar 8 en la app (el valor alojado)                        | Es el mismo error al revés: rompe el local (6) y cualquier cambio del panel.                                        |
| Dejar 6 y ajustar solo el panel de Supabase                 | La app dependería de un ajuste que vive fuera del repositorio y que nadie vería cambiar; falla en silencio.         |
| Leer la longitud de una variable de entorno (`EXPO_PUBLIC_`) | Es un ajuste más por entorno que mantener y que se desincroniza del panel; el rango cubre todos los casos.          |
| Aceptar cualquier texto en el campo                         | Pierde el filtro de formato (letras, espacios) que ahorra una llamada al servidor y un intento del límite.          |
