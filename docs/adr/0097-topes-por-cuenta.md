# 0097 · Topes por cuenta

- **Estado**: Aceptada
- **Fecha**: 2026-12-27
- **Tarea relacionada**: T10.5 («Revisión de seguridad…, límites»). Migración 047 y un código de error nuevo en la app. Es el hallazgo 4 de la revisión (ADR 0096) y cierra lo que dejaron para aquí los ADR
  0002, 0042, 0043, 0044, 0059, 0063 y 0074.

## Contexto

La RLS decide qué filas puede escribir cada uno, no cuántas. Con una cuenta propia y la API se podían crear millones de alimentos, planes o archivos en una base y un almacenamiento que comparten todos y
que se pagan por tamaño. Varias tareas anteriores lo dejaron anotado para esta.

## Decisión

**1. Un tope por tabla, holgado y contra el abuso.** Nadie que use la app con normalidad debería verlo. No es un plan de cuotas ni una decisión de producto.

| Qué | Tope |
| --- | --- |
| Alimentos propios · ejercicios propios · raciones de un alimento | 5000 · 2000 · 50 |
| Planes de un profesional (con plantillas y archivados) | 10 000, y 300 por hora |
| Días de un plan · comidas de un día · alimentos de una comida · ejercicios de un día | 120 · 20 · 60 · 60 |
| Cuestionarios de un profesional · preguntas de un cuestionario (con las retiradas) | 200 · 300 |
| Entrenos de un cliente en un día | 20 |
| Fotos de un cliente en un día · en total | 30 · 3000 |
| Archivos de fotos subidos en 24 horas · en total | 60 · 3300 |
| Recordatorios (la app deja 10) | 20 |
| Móviles con avisos | 10: se queda con los que valen y se va el más antiguo |

**2. Lo cuenta la base, una vez por orden.** Un solo trigger genérico (`private.enforce_row_limit`, con el tope y las columnas del dueño como argumentos) corre al final de cada `insert`, mira a los dueños
de las filas nuevas y deja de contar al pasar del tope. Mil filas de golpe cuestan una cuenta. Medido con el tope casi lleno: 1 ms en alimentos y 2 ms en planes.

**3. Un error claro.** `limit_reached`: «Aquí ya no cabe más: has llegado al máximo que se puede guardar.». No se reintenta, y un entreno que lo reciba desde la cola del móvil queda en «Pendiente de
sincronizar» con ese motivo.

**4. Los archivos, con una política aparte.** El archivo de una foto se sube antes que su fila, así que hace falta otro tope en Storage. Es una política restrictiva: solo puede quitar, y la que ya había no
se toca. Su rechazo llega a la app como un «no tienes permiso» sin más; por eso su número es mayor que el de las filas y quien use la app se encuentra antes con el texto claro.

**5. Los móviles no dan error.** Cada reinstalación deja un token nuevo. Rechazar el último dejaría sin avisos justo a quien lo acaba de instalar, así que se borra el que menos falta hace: primero los
revocados o muertos y después el que lleva más tiempo sin verse.

## Consecuencias y límites

- **No hay límite de llamadas por persona.** Supabase no ofrece uno por usuario en la API: habría que poner un proxy delante. Quien lance muchas a la vez ocupa conexiones hasta que las corta el tiempo
  máximo de 8 s. Se acepta para la beta, con invitación y pocos usuarios; se revisa con las métricas de T10.6.
- Dos órdenes simultáneas no se ven entre sí y pueden pasarse un poco del tope. Un bloqueo lo evitaría haciendo esperar a todos.
- Publicar muchas veces seguidas el mismo plan manda un aviso cada vez (ADR 0044). Lo frenan la confirmación y las preferencias de avisos del cliente (ADR 0078), y solo lo sufre un cliente propio, que
  puede irse.
- El peor caso en archivos es de unos 10 GB por cuenta (3300 de 3 MiB) y tarda dos meses en alcanzarse. Borrar deja sitio otra vez.
- Sin tope propio porque ya lo limita su clave: comidas marcadas, peso y medidas, series, preferencias y respuestas.
- Los planes archivados cuentan y hoy no se pueden borrar. Con 10 000 no es un problema real.

## Alternativas consideradas

| Alternativa | Por qué no |
| --- | --- |
| Comprobar el tope en cada RPC | Casi todas estas tablas se escriben directamente bajo RLS |
| Un contador por cuenta y tabla | Más rápido con millones de filas, pero hay que mantenerlo exacto en cada borrado y cascada. Contar hasta el tope cuesta 2 ms |
| Un trigger por fila | Insertar mil filas de golpe costaría mil cuentas |
| Un bloqueo por cuenta | Serializa las escrituras de quien no abusa para ganar una exactitud que no hace falta |
| Topes en la app | La app no es la frontera: se llama a la API sin ella |
