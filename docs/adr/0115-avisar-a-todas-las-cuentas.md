# 0115 · Avisar a todas las cuentas

- **Estado**: Aceptada
- **Fecha**: 2027-01-02
- **Tarea relacionada**: T9.1. Migración 051. Sin dependencias, módulos nativos ni claves nuevas.

## Contexto

Los términos prometen avisar 30 días antes de un cambio importante, de quitar una función si perjudica a alguien y de un cierre. No había forma de escribir a todas las cuentas.

Un aviso solo en la app no llega a quien no la abre, y uno solo por correo se pierde entre otros o acaba en la carpeta de no deseado.

## Decisión

**1. En la app y por correo, los dos.** Los términos lo dicen ya así.

**2. En la app, una tarjeta arriba de «Hoy» y del panel**, hasta que se pulsa «Entendido». Entonces queda anotado quién y cuándo, para poder demostrarlo. Es de quien la pulsa: si no se puede guardar, sigue ahí.

**3. El aviso se escribe a mano en el editor SQL** ([`avisar-a-todos.md`](../runbooks/avisar-a-todos.md)). Lleva título, texto y, si hace falta, el enlace a los términos, a la política o a la ayuda. Nunca una dirección libre: la app no abre lo que venga en los
datos. Va a todos, a los clientes o a los profesionales, y caduca solo.

**4. El correo se manda desde el panel de Resend**, el proveedor que ya hay, con la lista que da la base. Pasa pocas veces al año: una función que lo mandara sola necesitaría una clave nueva que guardar y rotar.

**5. Nadie lo toca por la API.** Las tablas están en `private`. La app solo puede leer los avisos que le faltan a la persona (`my_announcements`) y marcarlos (`read_announcement`).

## Consecuencias y límites

- **No es un aviso push.** Quien no abra la app se entera por el correo.
- El aviso sale al entrar en la app. Con ella ya abierta, al volver a cargar la pantalla.
- Sin conexión se ve el que ya se hubiera cargado, pero no se puede marcar.
- Un aviso mal escrito se corrige o se borra a mano. Quien ya lo leyó no lo vuelve a ver: para eso hay que publicar otro.
- Quién ha leído cada aviso se guarda mientras dure la cuenta. No va en la copia de los datos de la app, y la política lo dice.
- Con más de mil cuentas, el plan gratuito de Resend se queda corto.
- **Falta verlo en un móvil real.**

## Alternativas descartadas

| Opción | Por qué no |
| ------ | ---------- |
| Un aviso push a todos | Solo llega a quien los tiene activados, y habría que cambiar y volver a desplegar la función que los manda |
| Una pantalla para escribir avisos | Haría falta un rol de administrador en la app para algo que se hace una o dos veces al año |
| Una función que mande los correos | Otra clave que guardar y una forma más de escribir por error a todo el mundo |
| Guardar en el móvil que se ha leído | No serviría para demostrarlo, y volvería a salir en otro móvil |
