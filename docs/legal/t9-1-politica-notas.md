# Política de privacidad: qué revisar antes de publicarla

Acompaña al borrador de [`web/src/legal/privacidad.md`](../../web/src/legal/privacidad.md) y a las páginas de [borrado](../../web/src/legal/eliminar-cuenta.md) y [ayuda](../../web/src/legal/soporte.md) (T9.1, T9.8). Está escrito a partir de lo que
hace la app de verdad, no de una plantilla. No sustituye asesoría jurídica. Los términos de uso tienen [sus propias notas](t9-1-terminos-notas.md).

## Para el abogado

| Apartado | Qué dice el borrador | Qué hay que confirmar |
| --- | --- | --- |
| 1 | El profesional es el responsable de los datos de salud y evocoach, su encargado | Si es correcto. Y si, cuando el cliente no tiene profesional, el responsable pasa a ser evocoach, como dice |
| 1 | No se nombra un delegado de protección de datos | Si hace falta |
| 3 | Consentimiento explícito para los datos de salud y, aparte, para las fotos | Si basta para nutricionistas y entrenadores, o si los sanitarios necesitan otra base |
| 3 | Seguridad, fallos y recuentos de uso, por interés legítimo | Si se acepta, y si hay que dejar escrita la ponderación |
| 3, 6 y 8 | Las denuncias se guardan por obligación legal, 12 meses desde que se cierran, y no van en la copia de los datos | Si la base y el plazo son correctos, y qué se le enseña a la persona denunciada si pide ver sus datos |
| 3 | Sin el permiso de los datos de salud, un cliente no puede usar la app | Si el consentimiento sigue siendo libre |
| 4 | Un profesional nuevo ve todo el historial anterior del cliente | Si hay que limitarlo o volver a pedir permiso |
| 5 | Garantías para Estados Unidos, sin detallarlas por empresa | Qué garantía tiene cada una. Comprobado solo para Supabase y Resend (cláusulas tipo); faltan Expo, Google, Sentry y Vercel |
| 6 | Supabase puede tardar hasta 365 días en borrar sus copias | Si es aceptable y si está bien explicado |
| 6 y 9 | Al borrar la cuenta no queda prueba de los permisos ni de la petición | Si hay que conservar alguna, y cuánto tiempo |
| 9 | El borrado espera 14 días | Si encaja con el derecho de supresión |
| 10 | Solo mayores de 18, sin comprobar la edad | Si basta con declararlo |
| Arriba | Nombre, NIF y dirección del titular, a la vista | Qué dirección usar y si cumple también lo que la LSSI pide a la web |

Las demás dudas del diseño están en la [agenda de la consulta](t0-14-consulta-gestoria.md), §3 a §5.

## Lo que el texto promete y aún falta

Nada de esto impide revisar el borrador. Todo tiene que estar antes de publicarlo.

- [ ] **Un buzón de correo** para privacidad y ayuda, que alguien lea. El proveedor de ese correo también trata datos: hay que añadirlo a la tabla del apartado 4.
- [x] **Enlaces desde la app** a la política y a la ayuda, que Google exige dentro de la app. Las páginas se publican antes que la versión que las enlaza.
- [x] **Los términos de uso**, que el alta ya pide aceptar: hay un [borrador](t9-1-terminos-notas.md) por revisar.
- [ ] **Supabase de producción en el plan Pro**: de ahí salen los siete días de copias. En el plan gratuito no hay copias automáticas.
- [ ] **Altas sin terminar**: quien crea la cuenta y no acaba el alta se queda guardado sin plazo. Decidir cuándo se borran o decirlo en el apartado 6.
- [x] **El permiso para medir el uso**: la app lo pedía y no mide nada. Ya no lo pide ([ADR 0112](../adr/0112-sin-permiso-de-analitica.md)).
- [ ] **Subir las versiones en la app** (`CONSENT_VERSIONS`) a las publicadas, las de los permisos incluidas. Quien ya tenga cuenta tendrá que contestar otra vez ([ADR 0114](../adr/0114-volver-a-pedir-lo-aceptado.md)).

## Cómo se publica

Las páginas están ocultas en `evocoach.es`. En local y en las vistas previas de Vercel salen con el aviso «Borrador». Para publicarlas:

1. Cambia `status: borrador` por `status: aprobado` y la fecha `updated` en todos los textos de `web/src/legal/`, en un PR. En el mismo PR, sube `CONSENT_VERSIONS` en la app a esas versiones: una prueba falla si no coinciden.
2. En Vercel, solo en el entorno de producción, define `LEGAL_PAGES=published` y los datos del titular (`web/.env.example`). Nunca en el repositorio, que es público.
3. Cambia en `web/src/content/landing.ts` las dos frases que dicen que la política se publicará más adelante.

Si falta un dato o un texto sigue en borrador, la web no se construye y se queda la versión anterior.

## Lo que exige Google y dónde está

Leído el 2 de enero de 2027.

| Requisito | Dónde |
| --- | --- |
| Política en una página pública, no en PDF, titulada como tal y con el nombre de la app o del desarrollador ([datos del usuario](https://support.google.com/googleplay/android-developer/answer/10144311)) | `/privacidad` |
| Contacto para privacidad, qué datos, con quién se comparten, seguridad, plazos y borrado (la misma página) | Arriba y apartados 2, 4, 6, 7 y 9 |
| Una página para pedir el borrado sin tener la app, con el cómo bien visible ([borrado de cuentas](https://support.google.com/googleplay/android-developer/answer/13327111)) | `/eliminar-cuenta` |
| Decir en la ficha de Play que no es un producto sanitario ([apps de salud](https://support.google.com/googleplay/android-developer/answer/16679511)) | Pendiente, en la ficha (T10.7). La página de ayuda ya lo dice |
