# 0080 · Pulsar un aviso abre su pantalla: el módulo nativo guarda la pulsación y la zona abierta la atiende

- **Estado**: Aceptada.
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T8.11 («_Deep links_ desde notificaciones», aceptación: «Abre la pantalla correcta»). Sin migración, dependencias ni módulos nativos nuevos. **No está probada en
  un móvil** (hace falta una build con Firebase, T8.6).

## Contexto

Hay dos clases de avisos: los del servidor (ADR 0076, 0077) y los recordatorios de este móvil (ADR 0079). Pulsarlos solo abría la app donde estuviera. Tres cosas complican llevar a una pantalla:

- el aviso del servidor lleva **solo su id** (`data.notificationId`): ni el tipo ni a qué se refiere pasan por Expo ni por Google (ADR 0076);
- si el aviso **abre** la app, no se sabe aún si hay sesión ni de qué rol es, y las rutas de las dos zonas están cerradas: una navegación en ese momento se pierde (ADR 0017);
- Expo Router no abre nada por su cuenta: la documentación del SDK 58 deja a la app escuchar la pulsación y navegar.

## Decisión

**1. El destino pendiente lo guarda el módulo nativo; no hay un almacén nuestro.** `expo-notifications` conserva la última pulsación hasta que se le dice que la olvide, la mire alguien o no.
`core/notifications/notification-tap.ts` (`useNotificationTap`, `clearNotificationTap`) es el tercer fichero que puede importarlo, y no sabe nada de pantallas. Esto cierra lo que dejó abierto el
ADR 0017 sin un estado más que vaciar al cerrar sesión.

**2. La atiende la zona abierta.** `NotificationLinkHost` va en el `_layout` de cada zona. Solo existe cuando ya se sabe quién es la persona y su rol, así que una pulsación que abre la app, o que
llega sin sesión, espera sola hasta entonces. La olvida al empezar a atenderla: cada pulsación cuenta una vez, y pulsar otra vez el mismo recordatorio (que se repite con el mismo identificador)
vuelve a funcionar.

**3. El aviso del servidor se lee por su id bajo RLS** (`notifications`, solo los propios) y de su tipo sale la pantalla. **El recordatorio lleva qué recuerda** en sus datos, que no salen del
móvil: abre su pantalla sin leer nada, también sin conexión.

| Aviso                           | Pantalla                             |
| ------------------------------- | ------------------------------------ |
| Check-in pendiente              | El formulario de **ese** check-in    |
| Plan nuevo o actualizado        | Pestaña Plan                         |
| Cliente inactivo                | La ficha de **ese** cliente          |
| Código canjeado (aún sin envío) | Pestaña Clientes                     |
| Recordatorio de comida, entreno | Hoy                                  |
| Recordatorio de peso            | Registrar peso                       |
| Recordatorio de check-in        | Pestaña Check-in (no sabe cuál toca) |

El destino sale de una lista cerrada en la app (`domain/notification-link.ts`). Unos datos que no se reconocen, incluida una dirección, solo abren la app: un aviso nunca decide una ruta.

**4. A una pestaña se VUELVE; una pantalla se abre encima.** Las pestañas están siempre debajo, así que `router.dismissTo` cierra lo que hubiera encima; con `navigate` se apilaría una segunda copia
de todas las pestañas (comprobado con una mutación). Las pantallas usan `router.navigate`: «atrás» vuelve a donde se estaba, y si ya se estaba en ella no se duplica.

**5. Lo que no se puede abrir no molesta.** Un aviso de otra cuenta (la base no lo da), de la otra zona o de un tipo de una versión posterior deja a la persona donde estaba. Solo un fallo al leer se
enseña, con su texto y «Reintentar». Otra pulsación, o cerrar la sesión, deja sin efecto la lectura en curso.

**6. En la zona del cliente, el aviso vuelve a pedir lo que se está viendo.** Sin eso, quien ya estuviera en Plan seguiría viendo el plan anterior. En la del profesional no se hace: releerlo todo
volvería a pedir la foto que tuviera abierta y `photo-access` anotaría un acceso que no ha ocurrido (ADR 0062). La ficha se lee al abrirse de todas formas.

**7. El formulario de check-in ya no dice «ya no está pendiente» por lo que hubiera en la caché.** Un aviso de un check-in recién creado llega justo cuando la caché aún dice que no hay ninguno. Ahora
solo lo dice tras leerlo después de abrirse; antes, enseña la carga o el fallo con «Reintentar».

## Alternativas descartadas

- **Mandar el tipo y los identificadores en el aviso**, y ahorrarse la lectura. Relacionaría a un profesional con un cliente en servidores de Expo y Google (ADR 0010, 0076).
- **Mandar la ruta (`url`) en el aviso**, como el ejemplo de la documentación de Expo. Ata los avisos ya enviados a las rutas de una versión y deja que unos datos de fuera elijan la pantalla.
- **Un almacén propio de «destino pendiente» en el ancla** (lo que preveía el ADR 0017). Duplica lo que el módulo ya guarda y habría que vaciarlo al cerrar sesión.
- **Marcar el aviso como leído (`read_at`) al pulsarlo.** Ninguna pantalla lista avisos: sería una escritura que nadie lee.

## Consecuencias y límites

- Sin conexión, el aviso del servidor no se puede abrir: sale el error de red con «Reintentar». Los recordatorios sí.
- Si se pulsa un aviso con la sesión cerrada y entra **otra** persona, el del servidor no se abre (no es suyo), pero un recordatorio abre la misma pantalla para quien entre, si es cliente. No enseña
  nada de la otra cuenta.
- Mientras la cola tenga registros sin enviar, el check-in pendiente no se relee (ADR 0066): el formulario puede decir un instante que ya no está pendiente, hasta que la cola se vacía y se
  vuelve a leer solo.
- **Sin comprobar:** si Android mata el proceso y la app se reabre desde «recientes», el sistema puede volver a entregar la misma pulsación y abrir otra vez su pantalla. Se mira en la prueba manual
  (T8.12); si ocurre, bastaría con recordar el id del último aviso atendido.
- **Cambiado después (ADR 0103):** el aviso trae también su tipo; el de un plan y el de un código canjeado se abren sin leer la fila.
- **Corregido después (ADR 0090):** si Android había cerrado la app, pulsar un aviso abría la pantalla inicial.
- Un tipo de aviso nuevo se añade a `noticeDestination`; uno de recordatorio, a la lista de `notification-link.ts` (una prueba recorre `REMINDER_KINDS` y falla si falta).

## Verificación

Pruebas del dominio, del repositorio, del adaptador y de los recorridos con la navegación real (arranque en frío, sin sesión, con la app abierta, otra cuenta, otra zona, sin red, dos pulsaciones
seguidas, cierre de sesión a mitad), con mutaciones. **No está comprobado en un móvil** que el sistema entregue la pulsación como dice la documentación: es parte de T8.12.
