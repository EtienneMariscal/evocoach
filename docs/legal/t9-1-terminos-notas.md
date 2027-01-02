# Términos de uso: qué revisar antes de publicarlos

Acompaña al borrador de [`web/src/legal/terminos.md`](../../web/src/legal/terminos.md) (T9.1). Está escrito a partir de lo que hace la app de verdad, no de una plantilla. No sustituye asesoría jurídica. Las dudas sobre los datos personales están en las
[notas de la política](t9-1-politica-notas.md).

## Para el abogado

Las leyes se leyeron en el BOE el 2 de enero de 2027. «LGDCU» es el [Real Decreto Legislativo 1/2007](https://www.boe.es/buscar/act.php?id=BOE-A-2007-20555); «LSSI», la [Ley 34/2002](https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758), y «DSA», el [Reglamento (UE) 2022/2065](https://www.boe.es/buscar/doc.php?id=DOUE-L-2022-81573).

| Apartado | Qué dice el borrador | Qué hay que confirmar |
| --- | --- | --- |
| General | La app es gratis y no usa los datos para otra cosa | Si un cliente es «consumidor» ante evocoach aunque no pague (LGDCU, art. 59.4). De eso dependen varias filas de esta tabla |
| 1 | Se aceptan con una casilla, y no mandamos ningún correo | Si hace falta un acuse de recibo en 24 horas (LSSI, art. 28) |
| 5 | evocoach no comprueba la titulación de los profesionales | Si basta con decirlo o hay que pedir alguna prueba |
| 5 | El encargo del tratamiento (art. 28 del RGPD) es parte de los términos | Si vale aceptarlo con la misma casilla o necesita una aparte. El texto del encargo está sin escribir |
| 7 | Una persona revisa los avisos, que llegan por correo, y explica lo que decide | Si cumple la DSA (arts. 11, 12, 14, 16 y 17) y en qué idiomas hay que atender |
| 10, 12 y 13 | Avisamos 30 días antes de un cambio importante o del cierre | Si el plazo y los motivos son válidos (LGDCU, arts. 85 y 126) |
| 11 | Respondemos de los daños que causemos, sin ningún tope | Si conviene poner un límite frente a los profesionales. Con los consumidores la ley no lo deja (LGDCU, art. 86) |
| 12 | Te vas cuando quieras, sin coste, borrando la cuenta | Si se aplica el desistimiento de 14 días. En ese caso, desde el 25 de enero de 2027 la app necesita una función «desistir del contrato aquí» (LGDCU, art. 106 bis) |
| 14 | Contestamos a las quejas en 15 días | El plazo es el de la ley (LGDCU, art. 21.3), que pide además una vía postal y **un teléfono**. No hay ninguno en la web |
| 14 | No se habla de arbitraje ni de mediación, porque evocoach no está adherida a ningún sistema | Si basta con decirlo al contestar una queja que no se resuelve ([Ley 7/2017](https://www.boe.es/buscar/act.php?id=BOE-A-2017-12659), art. 40.3) |

El nombre «evocoach» no se reclama como propio en el apartado 8, a la espera de resolver la duda de la marca ([agenda de la consulta](t0-14-consulta-gestoria.md), §1 bis).

## Lo que el texto promete y aún falta

Nada de esto impide revisar el borrador. Todo tiene que estar antes de publicarlo.

- [ ] **El acuerdo de encargo del tratamiento** con cada profesional. En el apartado 5 sale como pendiente.
- [ ] **Denunciar desde dentro de la app.** Google lo exige a las apps con contenido de sus usuarios, aunque solo lo vean dos personas ([contenido generado por usuarios](https://support.google.com/googleplay/android-developer/answer/9876937)). Hoy solo hay un correo. También
  pide poder bloquear: terminar el vínculo ya lo hace, porque para volver a vincularse hace falta otro código.
- [ ] **Volver a pedir la aceptación** cuando cambie la versión. La app guarda qué versión se aceptó, pero no la compara con la actual. La política de privacidad promete lo mismo con los permisos.
- [ ] **Avisar a todas las cuentas** de un cambio o de un cierre. Hoy no hay forma de hacerlo.
- [ ] **Una guía para atender avisos**: quién los lee, en qué plazo, cómo se quita un contenido y cómo se suspende una cuenta.
- [ ] **Enlazarlos desde la app**, junto a su casilla del alta y en los ajustes. Las páginas se publican antes que la versión que las enlaza.
- [ ] **Un buzón de correo** y **subir `POLICY_VERSION`**, igual que para la política.

## Decisiones tomadas en el borrador

Se pueden cambiar; no salen de ninguna ley.

- 30 días para cualquier aviso previo. Un solo plazo es más fácil de recordar y de cumplir.
- Las fotos de progreso, con ropa interior o deportiva y sin nadie más. Google no admite contenido sexual y la app no revisa las fotos.
- Sin tope de responsabilidad, porque la beta es gratis y un límite mal puesto sería nulo.

## Cómo se publican

Con las demás páginas y a la vez: ver [cómo se publica](t9-1-politica-notas.md#cómo-se-publica). Además de lo que se dice allí, la web no se construye si un texto aprobado aún tiene algo «pendiente».
