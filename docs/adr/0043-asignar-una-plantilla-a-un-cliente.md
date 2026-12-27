# 0043 · Asignar una plantilla a un cliente: selector de clientes, fecha de inicio y copia como borrador

- **Estado**: Aceptada
- **Fecha**: 2026-12-05
- **Tarea relacionada**: T4.16 (plan §13, M4: «Asignar plantilla (RPC) + fechas»; aceptación: «El plan asignado es independiente»). La
  publicación del borrador resultante (y archivar el vigente) es T4.17.

## Contexto

`assign_template(p_template_id, p_client_id, p_starts_on)` existe desde la migración 006 (T1.12): copia una plantilla propia como
BORRADOR de un cliente con vínculo activo (con `copy_plan_tree`, la copia fiel: ids nuevos, nombres y macros tal cual, objetivos
incluidos) y deja `source_template_id` apuntando a la plantilla. Su prueba pgTAP ya cubre la independencia de la copia en los dos
sentidos y los errores (`forbidden`, `not_linked`). Lo que faltaba era usarla desde la app. No hace falta migración.

## Decisión

1. **Dónde se asigna**: desde la pantalla de la PLANTILLA (la abre la sección «Plantillas» de la Biblioteca). Un plan con cliente ofrece
   «Guardar como plantilla» (ADR 0042) y una plantilla ofrece «Asignar a un cliente»: son los dos botones de una misma posición de la
   pantalla, según `plan.clientId`. No se ofrece asignar desde la ficha del cliente (elegir primero el cliente y luego la plantilla
   sería el otro camino al mismo sitio: se añade si los probadores lo piden).
2. **Pantalla `/professional/plan/<plantilla>/assign`** (`AssignTemplateScreen`), en dos pasos como `AddFoodScreen` (ADR 0036):
   elegir el cliente y, si se quiere, decir desde qué día. «Cambiar» vuelve a la lista. Un solo envío al final.
3. **El selector de clientes lo une la ruta** (`ClientPicker` de `features/clients`, pasado como `picker`): `plans` no importa de
   `clients` porque la ficha del cliente ya importa de `plans` (su pestaña «Planes») y sería un ciclo. Es el mismo patrón que el
   selector de alimentos y el de ejercicios. El selector entrega `{ clientId, name }` (el nombre ya con el texto de relleno si el
   perfil no tiene nombre), no un `ClientSummary`, para que `plans` no conozca el modelo de la lista de clientes. Reutiliza los
   textos, el orden y el buscador de la lista de clientes (`sortClients`, `filterClients`: sin tildes ni mayúsculas).
4. **La fecha de inicio es opcional y se escribe `dd/mm/aaaa`** (aceptan también `-` y `.` y día o mes de una cifra); el botón «Hoy»
   la rellena con el día del dispositivo. No hay selector de fecha nativo: añadirlo es una dependencia con código nativo (build de
   EAS) para un campo que se usa una vez por asignación. El dominio (`parseStartDate`) comprueba contra el calendario que el día
   existe (31/02 y 29/02 de un año sin bisiesto no valen) y que el año está entre 2000 y 2100, el mismo rango que `plans_dates_range`
   de la migración 005; la base de datos sigue siendo la que manda. Se manda `YYYY-MM-DD` (regla 9: fechas «de día»); sin fecha no se
   manda el parámetro (la RPC lo declara `default null`). Solo hay fecha de inicio: la RPC no tiene fecha de fin.
5. **Al terminar** se abre el plan nuevo SUSTITUYENDO el formulario (`router.replace`): atrás lleva a la plantilla, no a un formulario
   ya enviado. La confirmación es ver el plan nuevo, con el nombre de la plantilla y en borrador.
6. **Qué se invalida**: solo la lista de planes de ESE cliente (`plansListKey(userId, clientId)`), también si falla (el servidor pudo
   guardarlo antes de caer la respuesta). La plantilla no cambia. Como `useCreatePlan`, la mutación no espera a la lista.
7. **Errores**: el texto de su código (`errors:<código>`). `not_linked` (el cliente ya no está vinculado) y `forbidden` (la plantilla
   no es suya) no son transitorios y salen sin «Reintentar»; un fallo de red sí lo lleva y reintenta con la misma fecha.
8. **Un cliente puede tener varios borradores**: asignar dos veces la misma plantilla crea dos borradores. El índice único es de planes
   ACTIVOS (migración 005), y publicar uno archiva el activo anterior (T4.17). No se avisa de que ya hay un borrador de esa plantilla.

## Consecuencias y límites

- **No se ha probado en un móvil** (fuente grande, TalkBack, teclado numérico para la fecha) ni contra el PostgREST de staging, y no
  hay E2E (Maestro no se ha podido ejecutar aquí). Sí se probaron el dominio de la fecha, el repositorio, el hook y las pantallas
  (selector y formulario) con el cliente simulado.
- La app no sabe de qué plantilla viene un plan (`source_template_id` no se lee): no hay aún «viene de la plantilla X» ni «ya
  asignada a este cliente».
- Cada llamada copia un árbol entero: desde T10.5 hay un tope de planes por profesional, en total y por hora (ADR 0097).
- El campo de fecha de `inputMode="numeric"` puede no ofrecer `/` en todos los teclados de Android: el separador `.` y `-` también
  valen, y «Hoy» evita escribirla.
- Sin migración nueva: nada que aplicar a staging.
