# 0102 · Copia de seguridad de las fotos

- **Estado**: Propuesta. No hay nada activado ni contratado: la decide el usuario.
- **Fecha**: 2026-12-28
- **Tarea relacionada**: sale del ensayo de T10.10 (`docs/runbooks/restaurar-copia.md`), y del riesgo R12 del plan («Pérdida de datos / copias insuficientes»).

## El problema

Las copias de Supabase guardan la base, no los archivos, ni siquiera en el plan Pro. Una foto borrada no vuelve. Y una hecha con la cámara de la app no está en ningún otro sitio: al subirla se borra del móvil.

Hoy puede borrarlas la propia persona, el borrado de cuentas, el barrido diario de archivos sin fila, quien entre en el panel y quien tenga la clave secreta. Un fallo nuestro en cualquiera de esos pasos sería definitivo.

## Las opciones

| | A. Nada, y decirlo | **B. Papelera de 14 días en Supabase** | C. Copia diaria en otra empresa de la UE | D. Otro proyecto de Supabase |
| --- | --- | --- | --- | --- |
| Un fallo nuestro borra de más | Se pierden | **Se recuperan** | Se recuperan | Se recuperan |
| La persona la borra sin querer | Se pierde | **Se recupera**, si nos lo pide | Se recupera | Se recupera |
| Se restaura la base de ayer | Fotos rotas | **Se recuperan** | Se recuperan | Se recuperan |
| Alguien con la clave secreta lo borra todo | Se pierden | Se pierden | **Se recuperan**, si la copia no se puede borrar | Se recuperan |
| Supabase las pierde o cierra la cuenta | Se pierden | Se pierden | **Se recuperan** | Según el fallo |
| Otra empresa guarda fotos de salud | No | **No** | Sí: contrato, política de privacidad y registro | No |
| Coste al mes (100 / 1000 clientes) | 0 | **≈ 0** | ≈ 0,15 € / 1,50 € | ≈ 10 USD |
| Trabajo | Ninguno | **Un PR** y activarla | Varios PR, otra clave que cuidar y otra cuenta | Como C |

El coste no decide. Supone tres fotos por semana y cliente, y 600 KB cada una, que es el máximo: unos 94 MB por cliente y año. El plan Pro incluye 100 GB, y el GB de más cuesta 0,0213 USD al mes. En C, el precio es el de
Scaleway en varios centros de datos (0,01606 € por GB al mes, sin IVA) y las fotos del primer año.

Descartadas: guardar una copia en el ordenador del usuario (fotos de salud en un portátil, y habría que borrar allí también) y dejar la foto en la galería del móvil (acabaría en Google Fotos sin que la persona lo pida).

## Propuesta

**1. Hacer B antes de la beta con clientes reales.** Supabase puede guardar las versiones anteriores de cada archivo (_object versioning_) y borrarlas solas pasado un plazo (_lifecycle policy_). Al borrar una foto desaparece de la
app igual que ahora, pero durante 14 días podemos recuperarla a mano. Cubre lo más probable, que es un fallo nuestro, sin dar las fotos a nadie más.

**2. Catorce días.** Más que los 7 de las copias de la base, para que al restaurarla estén las fotos de entonces. No más, porque son fotos que alguien ha querido borrar.

**3. Borrar la cuenta las borra de verdad, en el acto.** Esa persona ya ha esperado 14 días. No pasan por la papelera.

**4. Dejar C para antes de abrir al público.** Protege de lo menos probable y lo más grave, pero mete a otra empresa y a otra clave. Conviene decidirlo con el abogado delante.

## Antes de activarla

**No se puede activar sin cambiar el código.** Probado en local el 28 de diciembre de 2026, con la opción encendida:

| Qué | Qué pasa hoy si se activa | Qué hay que hacer |
| --- | --- | --- |
| Borrar una cuenta | **No termina nunca.** La función borra hasta que no queda nada, y siempre quedan versiones. La persona sigue en la base, puede entrar y sus fotos siguen en el disco | Listar y borrar por versión |
| Barrido diario | Toma cada foto borrada por un archivo sobrante, la «borra» otra vez y añade una marca al día | Mirar solo lo vigente |
| Topes por cuenta | Las fotos borradas y sus marcas cuentan | Contar solo lo vigente en el total |
| La propia persona, llamando a la API | Puede abrir la suya ya borrada | Limitar la lectura a lo vigente |

También se comprobó que una foto borrada se recupera y que la regla de los 14 días se guarda. No se ha esperado a que caduque ninguna ni se ha probado junto con una restauración de la base: esa fila de la tabla sale de la
documentación.

`npm run test:account` falla en ocho puntos con las versiones activadas: que pase con ellas es la condición para activarla. El CLI las trae apagadas; para probarlas hay que levantar el contenedor de Storage con
`STORAGE_VERSIONING_ENABLED=true`.

## Lo que hay que saber

- **Está en pruebas** (_public alpha_): Supabase avisa de que puede cambiar. Primero iría en staging. No se ha comprobado que nuestro proyecto la tenga disponible.
- **No se puede desactivar del todo**, solo pausar.
- **Una foto borrada tarda hasta 15 días en desaparecer de verdad.** La app dice «se borra de tu cuenta para siempre» y para la persona es así, pero la política de privacidad tiene que contarlo. **[abogado]**
- No hay botón para deshacer: recuperar una foto es a mano y a petición de su dueño.
- La regla que las borra corre una vez al día y no la vigila `job_health()`. Habría que mirarla.
- Quien tenga la clave secreta puede borrar también las versiones. De eso solo protege C.

## Lo que hay que decidir

1. ¿Hacemos B, con 14 días?
2. ¿Dejamos C para antes de abrir al público?

## Fuentes

Consultadas el 28 de diciembre de 2026: [versiones](https://supabase.com/docs/guides/storage/buckets/object-versioning) y [caducidad](https://supabase.com/docs/guides/storage/buckets/lifecycle-policies) en Supabase, sus
[copias](https://supabase.com/docs/guides/platform/backups) y [precios de archivos](https://supabase.com/docs/guides/platform/manage-your-usage/storage-size), el [precio de un proyecto más](https://supabase.com/docs/guides/platform/compute-and-disk)
y los [precios de Scaleway](https://www.scaleway.com/en/pricing/storage/).
