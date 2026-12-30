# 0103 · El aviso dice su tipo, y Xiaomi necesita «Inicio automático»

- **Estado**: Aceptada
- **Fecha**: 2026-12-30
- **Tarea relacionada**: T8.12 (prueba manual de avisos). Cambia el punto 6 del ADR 0076 y el 3 del ADR 0080, y corrige el 7 del ADR 0079. Sin migración, dependencias ni código nativo.

## Contexto

En la primera prueba con dos móviles (versión 2 de la pista interna de Play) fallaron dos cosas. Se miraron por USB en un POCO con Android 13:

1. **Pulsar «Tu plan se ha actualizado» parecía abrir solo la app.** Sí llegaba a Plan, pero después de leer el aviso en el servidor: unos 4,5 s con la app cerrada y buena conexión, y más con la sesión caducada. Mientras
   tanto se veía «Hoy», y la persona se iba antes (estuvo 2 y 6 s).
2. **Un recordatorio no sonó.** La alarma saltó casi dos minutos después de su hora, pero no se enseñó ningún aviso: la app estaba cerrada y Xiaomi tenía denegado su «Inicio automático». Además, Android reserva una hora de
   margen para un recordatorio programado de un día para otro, no «unos minutos».

## Decisión

**1. `send-push` manda también el tipo del aviso**: `data: { notificationId, type }`. No revela nada nuevo a Expo ni a Google: cada tipo ya tiene un título fijo y distinto, que viaja en el mismo mensaje. Siguen sin salir
la persona, el plan, el cliente y el check-in.

**2. Si el tipo basta, la pantalla se abre al momento**, sin leer la fila (`knownDestination`): plan publicado → Plan; código canjeado → Clientes. Funciona también sin conexión, con lo guardado en el móvil. El check-in y el
cliente inactivo necesitan un identificador que no viaja: se siguen leyendo antes.

**3. Convive con lo ya instalado.** Una app anterior ignora `type`; un aviso anterior, sin `type`, se lee como hasta ahora. La función y la app se pueden publicar en cualquier orden.

**4. «Recordatorios» lo explica en los móviles Xiaomi** (también Redmi y POCO), con un botón a los ajustes de evocoach. Una app no puede saber si el «Inicio automático» está encendido ni encenderlo, así que se dice siempre.

**5. El texto de la pantalla dice «hasta una hora»** de retraso.

## Consecuencias y límites

- Si se pulsa un aviso de plan que era para otra cuenta del mismo móvil, se abre Plan de quien tiene la sesión, como ya pasaba con los recordatorios. No enseña nada de la otra cuenta.
- El aviso de check-in y el de cliente inactivo siguen tardando lo mismo.
- Otros fabricantes también cierran apps en segundo plano; solo se avisa en el que se ha visto fallar.
- **Sin comprobar en un móvil**: el arreglo ya publicado, que el recordatorio suene con el «Inicio automático» encendido y un aviso real recibido con la app en pantalla.

## Alternativas descartadas

- **Mandar los identificadores** (o la ruta), para abrir también el check-in y la ficha al momento: relacionaría a un profesional con un cliente en servidores ajenos (ADR 0010).
- **Enseñar «Abriendo el aviso…» mientras se lee**: se seguiría esperando por algo que ya se sabe.
- **Alarmas exactas**: reducirían el retraso, pero piden un permiso especial y una build, y con la app cerrada Xiaomi seguiría sin arrancarla.
