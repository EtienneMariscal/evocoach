# 0106 · Clientes en dos grupos y cabecera de la ficha

- **Estado**: Aceptada
- **Fecha**: 2026-12-31
- **Tarea relacionada**: sigue al ADR 0105. Solo la app: sin migración, sin dependencias y sin módulos nativos. Cambia los ADR 0028, 0033 y 0071 en lo que se dice abajo.

## Contexto

La lista de clientes solo decía el nombre y desde cuándo lo son. El diseño los separa en «Requieren atención» y «En marcha», con sus iniciales, el motivo y un anillo de adherencia, y pone la misma información en la cabecera de la ficha.
El Panel ya lee todo eso con `get_dashboard`.

## Decisión

**1. Los grupos salen del Panel.** «Requieren atención» son los clientes con alguna bandera de `get_dashboard`, en el orden de riesgo del servidor; el resto va por nombre. La app no repite ninguna regla: qué es un aviso y desde cuántos días lo decide el servidor.

**2. Es la misma consulta y la misma caché que el Panel** (`useDashboardRows`), así que las dos pantallas no se contradicen. Mientras no se sepa cómo van, o si falla, la lista sale entera y sin grupos: se puede buscar y abrir igual. El fallo lo dice el Panel.
Un cliente sin fila (fuera del tope de 500) va en «En marcha» y dice desde cuándo es cliente.

**3. Una sola fila para las dos pantallas** (`ClientStatusRow`): iniciales, nombre, última actividad, anillo con su porcentaje y los avisos con icono. El anillo lleva acento desde el 80 % (`adherenceLevel`) y si no es neutro: la adherencia baja la dice su aviso, no el color.

**4. `Avatar`** (`@/ui/primitives`): iniciales de la primera y la última palabra, o una silueta. Es decorativo. La revisión de accesibilidad exige que el nombre de un botón incluya lo que se ve en él; las iniciales quedan fuera de esa regla por su `testID`.

**5. La cabecera de la ficha** (iniciales, nombre, desde cuándo y anillo) se ve en las cuatro pestañas. La barra de arriba pasa a decir «Ficha del cliente»: el nombre ya está debajo. Sin dato de adherencia no hay anillo, que parecería un 0 %.

**6. «Desvincular» pasa de cada fila al final del «Resumen» de la ficha.** Con iniciales y anillo no cabe en la fila, y es una acción rara y difícil de deshacer: mejor lejos de donde se toca a diario. La confirmación y el reintento no cambian (ADR 0028). Al terminar se vuelve a la pantalla anterior.

**7. Filtros en la lista** (`Chip`, `client-filters.ts`): los del diseño, de uno en uno y sumados a la búsqueda.

- «Check-in pendiente» y «Sin registrar» son dos filtros del Panel (`matchesFilter`), con la misma regla y el número de clientes al lado. El número no cambia al buscar.
- «Dieta» y «Rutina» son los clientes con un plan de ese tipo VIGENTE. Salen de una lectura nueva de `plans` (`plansRepository.active`: solo cliente y tipo, bajo RLS, sin migración). Un borrador no cuenta: el cliente aún no lo tiene.
- Si falla el Panel o la lectura de planes faltan solo sus filtros, sin aviso: la lista sigue entera.
- Van en varias líneas, no en una que se desplaza: con ella, los últimos no se verían.

## Consecuencias y límites

- Desvincular a varios clientes seguidos cuesta abrir la ficha de cada uno.
- «Clientes» y «Panel» se parecen más. Se distinguen en que «Clientes» busca y los enseña a todos, y el Panel resume y filtra.
- El Panel tiene también sus filtros, con botones y otro nombre para los inactivos: allí «Inactivos», como su aviso; aquí «Sin registrar», como el diseño.
- «Clientes» hace una lectura más, la de los planes vigentes, con un tope de 1000 (500 clientes con dieta y rutina).
- Del diseño faltan el objetivo del cliente y su semana (la app no los guarda), las pestañas en un solo control («Seguimiento» no cabe a 360 dp) y los botones fijos de abajo.
- **Falta verlo en un móvil real** con TalkBack.
