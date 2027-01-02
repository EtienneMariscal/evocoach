# Decisiones de arquitectura (ADR)

Una decisión por fichero `NNNN-titulo-corto.md`, con estado `Propuesta`, `Aceptada` o `Sustituida por NNNN`.
Plantilla: [0000-plantilla.md](0000-plantilla.md). No se editan las aceptadas: se escribe una nueva que las sustituya.

| Nº   | Decisión                                                    | Estado                                  |
| ---- | ----------------------------------------------------------- | --------------------------------------- |
| 0001 | [Nombre, dominio y `applicationId`](0001-nombre-dominio-applicationid.md) | Aceptada (`es.evocoach`; el nombre visible espera a T0.14) |
| 0002 | [Offline con outbox propia](0002-offline-outbox.md)         | Aceptada                                |
| 0003 | [Vínculo 1:1 reversible](0003-vinculo-1-a-1.md)             | Aceptada                                |
| 0004 | [Supabase en la UE y claves nuevas](0004-supabase-ue.md)    | Aceptada (región: ver 0022; DPA por verificar en T0.3) |
| 0005 | [Android primero, iOS en M12](0005-android-primero.md)      | Aceptada                                |
| 0006 | [Estilos y tokens de tema](0006-estilos-y-tokens.md)        | Aceptada                                |
| 0007 | [Contratos compartidos app ↔ Edge Functions](0007-contratos-compartidos.md) | Aceptada                                |
| 0008 | [Sin login social en el MVP](0008-sin-login-social-mvp.md)  | Aceptada                                |
| 0009 | [Cifrado de datos locales](0009-cifrado-datos-locales.md)   | Aceptada                                |
| 0010 | Proveedor de push y payloads sin datos de salud             | Pendiente (T8.5–T8.7)                   |
| 0011 | [Línea base de herramientas](0011-linea-base-herramientas.md) | Aceptada                              |
| 0012 | [Supabase local con CLI v3 y permisos explícitos](0012-supabase-local-cli-v3.md) | Aceptada      |
| 0013 | [Cuota de builds de EAS y build de iOS pospuesto](0013-cuota-eas-y-build-ios.md) | Aceptada      |
| 0014 | [Arranque de la sesión sin esperar a la red](0014-arranque-de-sesion-sin-red.md) | Aceptada      |
| 0015 | [Acceso por código de correo, sin enlaces ni PKCE](0015-acceso-por-codigo-de-correo.md) | Aceptada |
| 0016 | [Alta por rol con un solo envío y consentimientos antes del rol](0016-alta-por-rol-y-consentimientos.md) | Aceptada |
| 0017 | [Navegación por zonas con `Stack.Protected` y una ruta ancla](0017-navegacion-por-rol.md) | Aceptada |
| 0018 | [Un catálogo único de errores, `AppError` y límites de error por zona](0018-modelo-de-errores-compartido.md) | Aceptada |
| 0019 | [La web en dos piezas: landing ahora, panel después](0019-web-en-dos-piezas.md) | Aceptada |
| 0020 | [Identidad visual de la app: el sistema de diseño de Claude Design](0020-identidad-visual-claude-design.md) | Aceptada |
| 0021 | [Registro de fallos: un `logger` con lista de campos permitidos y Sentry en la UE](0021-registro-de-fallos-logger-y-sentry-ue.md) | Aceptada |
| 0022 | [Región de Supabase: Irlanda en staging y producción](0022-region-supabase-irlanda.md) | Aceptada |
| 0023 | [Consultas: claves por cuenta, red del dispositivo y qué se registra y qué se avisa](0023-consultas-claves-red-y-fallos.md) | Aceptada |
| 0024 | [Ajustes: tema guardado en el dispositivo, caché vaciada al irse la cuenta y etiqueta de rol en los registros](0024-ajustes-tema-cache-de-cuenta-y-etiqueta-de-rol.md) | Aceptada |
| 0025 | [Pruebas E2E con Maestro: flujos en `e2e/`, selectores por `testID` y comprobación estática](0025-pruebas-e2e-con-maestro.md) | Aceptada |
| 0026 | [Enlaces de invitación: ruta pública `invite/[code]`, código pendiente en memoria y App Links por configuración](0026-enlaces-de-invitacion.md) | Aceptada |
| 0027 | [El profesional del cliente y el canje del código fuera del alta](0027-el-profesional-del-cliente-y-el-canje-fuera-del-alta.md) | Aceptada |
| 0028 | [Terminar el vínculo desde las dos partes: un flujo, una confirmación y un solo envío a la vez](0028-terminar-el-vinculo-desde-las-dos-partes.md) | Aceptada |
| 0029 | [Búsqueda de alimentos: una RPC `SECURITY DEFINER` para que el índice trabaje y una pantalla con retraso y tope](0029-busqueda-de-alimentos-rpc-definer.md) | Aceptada |
| 0030 | [Alimentos propios: alta y edición con coma decimal, validación espejo de la base de datos y sin migración](0030-alimentos-propios-alta-y-edicion.md) | Aceptada |
| 0031 | [Importación del catálogo de alimentos: un script que genera SQL idempotente, solo Open Food Facts por ahora](0031-importacion-del-catalogo-de-alimentos.md) | Aceptada |
| 0032 | [Catálogo de ejercicios: semilla propia, la misma búsqueda `DEFINER` que los alimentos y ejercicios propios con enlace `https`](0032-catalogo-de-ejercicios-semilla-y-busqueda.md) | Aceptada |
| 0033 | [Ficha del cliente: una pantalla con cuatro pestañas, lectura bajo RLS y sin migración](0033-ficha-del-cliente-shell-y-pestanas.md) | Aceptada |
| 0034 | [Lista de planes y plan vacío: consultas bajo RLS sin migración, borrador siempre y plantillas en la Biblioteca](0034-lista-de-planes-y-plan-vacio.md) | Aceptada |
| 0035 | [Constructor de dieta I: días y comidas con altas al final, una sola lectura y sin migración](0035-constructor-de-dieta-dias-y-comidas.md) | Aceptada |
| 0036 | [Constructor de dieta II: alimentos con cantidad, totales de la comida y del día, y el selector unido por la ruta](0036-constructor-de-dieta-alimentos-y-totales.md) | Aceptada |
| 0037 | [Constructor de dieta III: objetivos diarios de kcal y macros, y aviso por día cuando se apartan](0037-constructor-de-dieta-objetivos-y-avisos.md) | Aceptada |
| 0038 | [Estructura de la dieta: reordenar y duplicar por RPC atómica, renombrar y borrar con confirmación](0038-estructura-de-la-dieta-reordenar-duplicar-renombrar-y-borrar.md) | Aceptada |
| 0039 | [Constructor de rutina I: días y ejercicios con series, repeticiones, descanso, RPE y nota](0039-constructor-de-rutina-dias-y-ejercicios.md) | Aceptada |
| 0040 | [Constructor de rutina II: subir, bajar y duplicar ejercicios por RPC atómica](0040-constructor-de-rutina-reordenar-y-duplicar-ejercicios.md) | Aceptada |
| 0041 | [Control de concurrencia optimista: `updated_at` como versión de lo que se edita en un plan](0041-control-de-concurrencia-optimista-con-updated-at.md) | Aceptada |
| 0042 | [Guardar un plan como plantilla: RPC `save_as_template` y botón en el plan del cliente](0042-guardar-un-plan-como-plantilla.md) | Aceptada |
| 0043 | [Asignar una plantilla a un cliente: selector de clientes, fecha de inicio y copia como borrador](0043-asignar-una-plantilla-a-un-cliente.md) | Aceptada |
| 0044 | [Publicar y archivar un plan: aviso `plan_published` en cola y RPC `archive_plan`](0044-publicar-y-archivar-un-plan.md) | Aceptada |
| 0045 | [«Hoy» del cliente: la dieta vigente y el día que toca](0045-hoy-del-cliente-la-dieta-vigente-y-el-dia-que-toca.md) | Aceptada |
| 0046 | [La longitud del código de correo la fija el servidor, no la app (acepta 6 a 10 dígitos)](0046-longitud-del-codigo-de-correo-la-fija-el-servidor.md) | Aceptada |
| 0047 | [`Screen` no repite la zona segura que ya cubren la cabecera y la barra de pestañas](0047-screen-no-repite-la-zona-segura-de-cabecera-y-pestanas.md) | Aceptada |
| 0048 | [Marcar una comida como hecha: escritura optimista por `id`, una a una y sin outbox todavía](0048-marcar-una-comida-como-hecha-optimista-por-id-y-sin-outbox.md) | Aceptada |
| 0049 | [Entreno del cliente: la rutina vigente, el día y la ficha de cada ejercicio](0049-entreno-del-cliente-la-rutina-vigente-y-sus-ejercicios.md) | Aceptada |
| 0050 | [Peso del cliente: registro de un valor por día, historial y gráfica](0050-peso-del-cliente-registro-historial-y-grafica.md) | Aceptada |
| 0051 | [Adherencia: definición provisional y dominio puro](0051-adherencia-definicion-y-dominio.md) | Aceptada (parte sustituida por la 0056) |
| 0052 | [Sesión de entreno: empezar, registrar las series una a una y descansar](0052-sesion-de-entreno-series-una-a-una-y-descanso.md) | Aceptada |
| 0053 | [Medidas corporales del cliente: un valor por tipo y día, historial por tipo](0053-medidas-corporales-un-valor-por-tipo-y-dia.md) | Aceptada |
| 0054 | [Terminar el entreno: hora de fin acotada, resumen de solo lectura y «la última vez» de cada ejercicio](0054-terminar-el-entreno-resumen-y-ultima-vez.md) | Aceptada |
| 0055 | [Progreso del cliente: una sección «Entrenos» con el historial de entrenos terminados](0055-progreso-del-cliente-historial-de-entrenos.md) | Aceptada |
| 0056 | [Vista semanal del plan y cuota semanal de entrenos](0056-vista-semanal-del-plan-y-cuota-semanal-de-entrenos.md) | Aceptada |
| 0057 | [Ficha del cliente: el seguimiento (peso, medidas y entrenos) que ve el profesional, de solo lectura](0057-ficha-del-cliente-seguimiento-del-profesional-solo-lectura.md) | Aceptada |
| 0058 | [Fotos de progreso I: cámara, selector del sistema y recodificado sin metadatos](0058-fotos-de-progreso-captura-y-recodificado-sin-metadatos.md) | Aceptada |
| 0059 | [Fotos de progreso II: subida a Storage con progreso, reintento idempotente y permiso de fotos](0059-fotos-de-progreso-subida-a-storage-con-progreso-y-reintento.md) | Aceptada |
| 0060 | [Fotos de progreso III: `photo-access`, una URL firmada de 60 s con el acceso registrado](0060-fotos-de-progreso-photo-access-url-firmada-de-60-s.md) | Aceptada |
| 0061 | [Fotos de progreso IV: galería del cliente, borrado y comparador](0061-fotos-de-progreso-iv-galeria-borrado-y-comparador.md) | Aceptada |
| 0062 | [Fotos de progreso V: el visor del profesional, donde cada foto abierta es un acceso registrado](0062-fotos-de-progreso-v-visor-del-profesional-y-acceso-registrado.md) | Aceptada |
| 0063 | [Cuestionarios de check-in I: el constructor del profesional, con preguntas solo-añadir y dos RPC atómicas](0063-cuestionarios-de-check-in-i-constructor-del-profesional-y-preguntas-solo-anadir.md) | Aceptada |
| 0064 | [Cuestionarios de check-in II: asignar un cuestionario y un día a cada cliente, y soltarlo al archivarlo](0064-cuestionarios-de-check-in-ii-asignar-cuestionario-y-dia-a-cada-cliente.md) | Aceptada |
| 0065 | [Check-ins semanales: el job de pg_cron que los crea a la hora local del cliente](0065-check-ins-semanales-el-job-de-pg-cron-que-los-crea-a-la-hora-local-del-cliente.md) | Aceptada |
| 0066 | [Check-ins semanales: el formulario del cliente, con borrador local y envío por la cola](0066-check-ins-semanales-el-formulario-del-cliente-con-borrador-local-y-envio-por-la-cola.md) | Aceptada |
| 0067 | [Check-ins semanales: la bandeja del profesional, la revisión con comentario y el historial del cliente](0067-check-ins-semanales-la-bandeja-del-profesional-la-revision-con-comentario-y-el-historial-del-cliente.md) | Aceptada |
| 0068 | [Pruebas de fotos y check-ins: recorridos de punta a punta y flujo E2E del check-in](0068-pruebas-de-fotos-y-check-ins-recorridos-de-punta-a-punta-y-flujo-e2e-del-check-in.md) | Aceptada |
| 0069 | [Adherencia en SQL y recálculo de client_activity con un job de pg_cron](0069-adherencia-en-sql-y-recalculo-de-client-activity-con-un-job-de-pg-cron.md) | Aceptada |
| 0070 | [get_dashboard: el panel del profesional en una sola llamada](0070-get-dashboard-el-panel-del-profesional-en-una-sola-llamada.md) | Aceptada |
| 0071 | [La pantalla Panel del profesional: números, filtros y la lista por riesgo](0071-la-pantalla-panel-del-profesional-numeros-filtros-y-la-lista-por-riesgo.md) | Aceptada |
| 0072 | [El umbral de inactividad del profesional: se edita en sus ajustes y manda en el Panel](0072-el-umbral-de-inactividad-del-profesional-se-edita-en-sus-ajustes-y-manda-en-el-panel.md) | Aceptada |
| 0073 | [El perfil profesional es solo de su dueño: sin lectura para el cliente vinculado](0073-el-perfil-profesional-es-solo-de-su-dueno-sin-lectura-para-el-cliente-vinculado.md) | Aceptada |
| 0074 | [Avisos push del dispositivo: permiso en contexto, token registrado por RPC y revocado al cerrar la sesión](0074-avisos-push-del-dispositivo-permiso-en-contexto-token-por-rpc-y-revocado-al-cerrar-la-sesion.md) | Aceptada |
| 0075 | [Push en Android: google-services.json fuera del repositorio y la clave FCM solo en EAS](0075-push-en-android-google-services-fuera-del-repositorio-y-clave-fcm-solo-en-eas.md) | Aceptada |
| 0076 | [Envío de avisos push: cola en notifications, función send-push y recibos](0076-envio-de-avisos-push-cola-en-notifications-funcion-send-push-y-recibos.md) | Aceptada |
| 0077 | [Aviso diario al profesional por cada cliente inactivo](0077-aviso-diario-al-profesional-por-cada-cliente-inactivo.md) | Aceptada |
| 0078 | [Preferencias de aviso y horas silenciosas: las aplica el servidor al reclamar la cola](0078-preferencias-de-aviso-y-horas-silenciosas-las-aplica-el-servidor-al-reclamar-la-cola.md) | Aceptada |
| 0079 | [Recordatorios del cliente: avisos locales que se repiten y siguen al plan](0079-recordatorios-del-cliente-avisos-locales-que-se-repiten-y-siguen-al-plan.md) | Aceptada |
| 0080 | [Pulsar un aviso abre su pantalla](0080-pulsar-un-aviso-abre-su-pantalla.md) | Aceptada |
| 0081 | [Pruebas de los avisos: `deno test` del `index.ts` y un recorrido en la base](0081-pruebas-de-los-avisos-deno-test-del-index-y-recorrido-en-la-base.md) | Aceptada |
| 0082 | [Retirar el permiso de los datos de salud termina el vínculo](0082-retirar-el-permiso-de-los-datos-de-salud-termina-el-vinculo.md) | Aceptada |
| 0083 | [Retirar el permiso de las fotos se nota también en lo que ya está abierto, y corta las nuevas](0083-retirar-el-permiso-de-las-fotos-se-nota-tambien-en-lo-que-ya-esta-abierto.md) | Aceptada |
| 0084 | [Borrar la cuenta: 14 días en pausa y después, de verdad](0084-borrar-la-cuenta-14-dias-en-pausa-y-despues-de-verdad.md) | Aceptada |
| 0085 | [Barrido diario de los archivos de Storage sin fila](0085-barrido-diario-de-los-archivos-de-storage-sin-fila.md) | Aceptada |
| 0086 | [Logotipo e iconos: todo sale de un solo SVG](0086-logotipo-e-iconos-desde-un-solo-svg.md) | Aceptada |
| 0087 | [Las fotos de progreso no se pueden capturar](0087-las-fotos-de-progreso-no-se-pueden-capturar.md) | Aceptada |
| 0088 | [Actualizaciones sin build, con una versión nativa propia](0088-actualizaciones-sin-build.md) | Aceptada |
| 0089 | [Los días de la semana de un plan se eligen en el constructor](0089-dias-de-la-semana-en-el-constructor-de-planes.md) | Aceptada |
| 0090 | [Abrir un aviso cuando Android ha cerrado la app](0090-abrir-un-aviso-cuando-android-ha-cerrado-la-app.md) | Aceptada |
| 0091 | [Exportar los datos de la cuenta en varios archivos](0091-exportar-los-datos-de-la-cuenta.md) | Aceptada |
| 0092 | [El cliente ve quién ha abierto sus datos](0092-el-cliente-ve-quien-ha-abierto-sus-datos.md) | Aceptada |
| 0093 | [Qué se borra solo y cuándo](0093-que-se-borra-solo-y-cuando.md) | Aceptada |
| 0094 | [Que no quede nada al borrar una cuenta, comprobado](0094-que-no-quede-nada-al-borrar-una-cuenta.md) | Aceptada |
| 0095 | [Carga, vacío y error en todas las pantallas](0095-carga-vacio-y-error-en-todas-las-pantallas.md) | Aceptada |
| 0096 | [Revisión de seguridad antes de la beta](0096-revision-de-seguridad-antes-de-la-beta.md) | Aceptada |
| 0097 | [Topes por cuenta](0097-topes-por-cuenta.md) | Aceptada |
| 0098 | [Los flujos E2E, cada noche en el CI](0098-los-flujos-e2e-en-el-ci.md) | Aceptada |
| 0099 | [Accesibilidad: letra al máximo, nombres y tamaños](0099-accesibilidad.md) | Aceptada |
| 0100 | [Métricas de producto con recuentos, en la base](0100-metricas-de-producto.md) | Aceptada |
| 0101 | [Un job parado avisa solo](0101-un-job-parado-avisa-solo.md) | Aceptada |
| 0102 | [Copia de seguridad de las fotos](0102-copia-de-seguridad-de-las-fotos.md) | Propuesta |
| 0103 | [El aviso dice su tipo, y Xiaomi necesita «Inicio automático»](0103-el-aviso-dice-su-tipo.md) | Aceptada |
| 0104 | [Base visual: iconos, tarjetas con sombra, botones en píldora y barra flotante](0104-base-visual-iconos-tarjetas-y-barra.md) | Aceptada |
| 0105 | [El resumen de «Hoy»: anillo del día, semana y peso](0105-resumen-de-hoy.md) | Aceptada |
| 0106 | [Clientes en dos grupos y cabecera de la ficha](0106-clientes-en-grupos-y-ficha.md) | Aceptada |
| 0107 | [El resto de «Hoy»: saludo, próxima comida y check-in pendiente](0107-saludo-proxima-comida-y-check-in.md) | Aceptada |
| 0108 | [La ficha del cliente: secciones en un control, resumen completo y botón de plan](0108-resumen-de-la-ficha.md) | Aceptada |
| 0109 | [El entreno: tabla de series y descanso fijo abajo](0109-tabla-de-series-y-descanso-abajo.md) | Aceptada |
| 0110 | [El entreno, un ejercicio cada vez](0110-un-ejercicio-cada-vez.md) | Aceptada |
| 0111 | [Check-in y peso: «−» y «+», escala en casillas y media de 7 días](0111-check-in-y-peso.md) | Aceptada |
| 0112 | [La app no pide permiso para medir el uso](0112-sin-permiso-de-analitica.md) | Aceptada |
| 0113 | [Denunciar desde la app](0113-denunciar-desde-la-app.md) | Aceptada |
| 0114 | [Volver a pedir lo aceptado cuando cambia](0114-volver-a-pedir-lo-aceptado.md) | Aceptada |
