# 0089 · Los días de la semana de un plan se eligen en el constructor

- **Estado**: Aceptada
- **Fecha**: 2026-12-26
- **Tarea relacionada**: hallazgo de las pruebas en el móvil del 18 y del 25 de diciembre. Cierra lo que dejaron abierto las ADR 0035, 0045 y 0049. Sin migración, sin
  dependencias nuevas y sin módulos nativos

## Contexto

Un profesional llamó «Lunes» a un día de la dieta y al cliente le salió un viernes: el nombre no fija nada y los días se turnaban. La base ya guarda los días de la semana
(`plan_days.weekdays`, con su permiso de escritura y su comprobación), y «Hoy», la vista semanal, la adherencia y los recordatorios ya los respetan. Solo faltaba poder elegirlos.

## Decisión

**1. Se eligen al editar un día** («Opciones» → «Editar»), con siete casillas, en dietas y en rutinas. Se guardan junto con el nombre y con el mismo control de cambios (ADR 0041).
Al añadir un día no se piden: el alta sigue siendo un campo, y su ayuda dice dónde se eligen.

**2. Un día de la semana es de un solo día del plan.** El que ya tiene otro sale desactivado y dice cuál lo tiene. La base no lo impide a propósito: duplicar un día copia también los suyos.

**3. La pantalla avisa cuando al cliente no le va a salir un día.** Pasa en dos casos, y los dos salen de la regla que ya existía: otros días tienen día de la semana y este no, o uno
anterior de la lista ya se lo lleva. Una prueba compara el aviso con `scheduledDayOn`, la función que decide qué le toca al cliente.

## Consecuencias y límites

- Mientras nadie elija nada, todo sigue igual: las dietas se turnan y en las rutinas elige el cliente.
- En una rutina, elegir días cambia cómo se cuenta la adherencia: un entreno por cada día que toca, en vez de la cuota semanal (ADR 0056).
- En un plan activo el cambio se ve al momento, como cualquier otra edición. El aviso al cliente sale al pulsar «Publicar los cambios».
- Para mover un día de la semana de un día del plan a otro hay que quitarlo primero del que lo tiene.

## Alternativas descartadas

| Alternativa                                        | Por qué no                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Deducirlo del nombre del día                       | «Lunes y jueves» o «Día de pierna» no se pueden interpretar con seguridad                        |
| Que la base rechace un día de la semana repetido   | Duplicar un día fallaría, o la copia perdería los suyos sin decirlo                              |
| Pedirlos también al añadir el día                  | Siete casillas más en un formulario que hoy es un campo; quien no los usa tendría que saltárselas |
