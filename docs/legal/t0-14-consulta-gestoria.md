# T0.14 · Consulta con gestoría y abogado de protección de datos

> Repo público: aquí van **preguntas y conclusiones**, nunca datos personales ni documentos firmados. Las notas con
> datos personales se guardan fuera del repo.
>
> Criterio de aceptación de T0.14: notas y siguiente paso por escrito.

## A quién consultar

Probablemente hagan falta **dos perfiles**, que a veces no coinciden en la misma persona:

1. **Gestor o asesor fiscal y laboral**, para el alta como autónomo y la facturación.
2. **Abogado o consultor de protección de datos con experiencia en salud** (RGPD art. 9 y LOPDGDD), para roles,
   DPA, política de privacidad, RAT y EIPD.

Pregunta de filtro antes de reservar: «¿Habéis hecho RGPD de una aplicación que trata datos de salud, con el
profesional como responsable y nosotros como encargado?». Una gestoría generalista suele cubrir solo el punto 1.

## Contexto para llevar (una página)

- App móvil (Android primero) con dos roles: profesional de nutrición o entrenamiento y sus clientes (1 cliente = 1
  profesional a la vez). Beta gratuita; cobro de suscripciones a los profesionales en una fase 2.
- Se tratan datos de salud: peso, medidas, planes de dieta y entrenamiento, registros diarios, check-ins y fotos de
  progreso. Alojados en Supabase (UE). Hoy el titular es una **persona física** sin alta de autónomo.
- Roles previstos (plan §7.1): el **profesional es responsable** de los datos de salud de su cliente y **evocoach es
  encargado** (art. 28, con DPA); evocoach es **responsable** de la cuenta, la autenticación y la seguridad.
- Base de licitud prevista: consentimiento explícito del cliente (art. 9.2.a) por finalidades separadas.

## Preguntas

### 1. Alta de autónomo y facturación

- ¿Cuándo darse de alta: antes de la beta pública, antes de cobrar o antes de crear la cuenta de Google Play?
- Epígrafe de IAE y régimen que corresponden a desarrollar y explotar una app. ¿Cuota reducida de inicio y requisitos?
- Obligaciones desde el primer día (facturas, IVA, IRPF, trimestres) y qué cambia al cobrar suscripciones a
  profesionales (España/UE) y a clientes particulares.
- ¿Conviene constituir sociedad desde el principio por responsabilidad? ¿Seguro de responsabilidad civil o ciber?

### 1 bis. Marca «evocoach» (T0.1)

TMview (2026-12-02) muestra una marca denominativa idéntica, registrada en Francia (INPI, solicitada el 2023-10-05) en
las clases 9, 35, 41 y 42, y ninguna en España ni en la UE con ese nombre exacto (detalle en el ADR 0001). El dominio
`evocoach.es` ya está comprado.

- ¿Qué riesgo hay en usar el nombre en España y en publicar en Google Play, que es global y llega a Francia?
- ¿Una marca nacional francesa podría oponerse a nuestro registro en la OEPM o en la EUIPO? ¿Y reclamar por el uso en
  Francia aunque no registremos nada?
- ¿Hay que comprobar el uso real de esa marca por su titular (puede estar sin explotar) antes de decidir?
- ¿Conviene cambiar de nombre, buscar un acuerdo o seguir? El `applicationId` ya está fijado (`es.evocoach`, 2026-12-19,
  ADR 0001) y no lleva el nombre comercial a la vista: la respuesta decide el **nombre visible** de la app y de la ficha de
  Play, que sí se pueden cambiar, pero conviene tenerla antes de abrir la prueba cerrada.

### 2. Estado «trader» en las tiendas (T0.2)

Google exige declarar el estado trader **al crear la cuenta** (las existentes, antes del 1-feb-2027) y, desde el
1-mar-2027, una cuenta personal trader muestra teléfono y dirección en la ficha. Declararse no-trader siendo trader
puede acabar en suspensión de la cuenta.

- ¿Una app gratuita en beta, con intención de cobrar después, es actividad profesional a estos efectos?
- Si procede ser trader: ¿qué dirección y teléfono se pueden usar (domicilio profesional, oficina virtual, dirección de
  la gestoría) y qué exige Google/Apple para aceptarlos?
- ¿Cuenta personal o de organización? ¿Cambia algo en la prueba cerrada obligatoria (12 testers durante 14 días)?

### 3. Roles RGPD y bases de licitud

- ¿Es correcta la asignación responsable (profesional) / encargado (evocoach) para los datos de salud del cliente?
  ¿Y cuando el cliente se registra por su cuenta antes de vincularse a un profesional?
- Consentimiento explícito como base común para nutricionistas (profesión sanitaria) y entrenadores. ¿Basta o conviene
  distinguir el art. 9.2.h para los sanitarios?
- ¿Es obligatorio un delegado de protección de datos?

### 4. Documentos

- **DPA con cada profesional**: ¿aceptación dentro de la app (clic) o firma? Contenido mínimo del art. 28 y lista de
  subencargados con aviso de cambios.
- **Política de privacidad y términos** (T9.1): contenido mínimo, idioma, versionado y cómo se acredita la aceptación.
- **RAT (art. 30)** y **EIPD (art. 35)** antes de la beta pública: quién las redacta y qué parte se puede preparar antes.
- **Brechas (art. 33/34)**: revisar el runbook previsto (detectar, contener, evaluar, notificar a la AEPD en ≤ 72 h).

### 5. Decisiones abiertas del diseño (necesitan criterio legal)

Salieron al diseñar la base de datos y están anotadas en las migraciones:

1. **Fotos de progreso**: el consentimiento no va ligado a un profesional ni al vínculo. Si el cliente cambia de
   profesional, el nuevo lee los metadatos de todas las fotos. ¿Hay que volver a pedir consentimiento por profesional?
2. **Historial**: un profesional nuevo con vínculo activo lee **todo** el historial del cliente, también el anterior a su
   vínculo. ¿Debe acotarse a partir del inicio del vínculo?
3. **Registro de accesos**: solo registra lo que pasa por la entrega de fotos y la apertura de la ficha del cliente, no
   toda lectura. ¿Cómo redactar la promesa al cliente sin decir «todos los accesos»?
4. **Fotos sin consentimiento**: el cliente puede subirlas aunque no haya consentido (lo impide la pantalla, no la base
   de datos). Si ha dicho que no, o lo retira, la base ya no guarda ninguna más (T9.3). ¿Es aceptable? ¿Y conservar las que
   ya tenía al retirarlo?
5. **Borrado de cuenta**: no queda huella del consentimiento ni de la solicitud de borrado. ¿Debe conservarse alguna
   prueba, y cuánto tiempo?
6. **Retirada del consentimiento**: una URL firmada ya emitida (60 s) sigue valiendo hasta caducar.
7. **Conservación por el profesional** tras desvincularse: ¿qué debe conservar y cuánto tiempo (historia clínica,
   obligaciones fiscales), y cómo encaja con la supresión que pida el cliente?
8. **Notificaciones push**: pasan por Expo (EE. UU.). Opción mínima: enviar solo un identificador de notificación,
   sin texto ni tipo. ¿Basta con eso, o hace falta evitar el proveedor?
9. **Menores**: la app se declara 18+ en los términos, sin verificar la edad. ¿Es suficiente?
10. **Plazos de retención** previstos: registro de accesos 12 meses, notificaciones entregadas 90 días, copias de
    seguridad del proveedor hasta 365 días tras el borrado.
11. **Transferencias**: Supabase (matriz en EE. UU., cláusulas tipo), Expo Push (EE. UU.), Sentry y PostHog en la UE.
    ¿Bastan cláusulas tipo y minimización, o hace falta una evaluación de impacto de la transferencia?
12. **Retirar el consentimiento de los datos de salud** (T9.2, ADR 0082): la app termina el vínculo con el profesional al
    instante, archiva el plan y no guarda más datos hasta que se vuelva a dar. Lo ya guardado sigue en la cuenta del
    cliente hasta que lo borre. ¿Es correcto conservarlo así, o hay que ofrecer el borrado en el mismo momento? ¿Hay que
    informar al profesional del motivo?
13. **Borrar la cuenta** (T9.4, ADR 0084): desde que un cliente lo pide, su profesional deja de ver sus datos, y a los 14
    días se borran todos. ¿Puede eso chocar con lo que el profesional deba conservar (punto 7)? Al revés, si se borra un
    profesional, sus clientes conservan los planes que recibieron, sin su nombre. ¿Es correcto? ¿Hay que avisar a los
    clientes, y con qué antelación?

## Notas de la consulta

_Fecha, con quién y conclusiones (sin datos personales)._

## Siguiente paso

_Qué se hace, quién y para cuándo._
