# 0001 · Nombre, dominio y applicationId

- **Estado**: Propuesta (borrador: faltan la búsqueda de marca, el dominio y el applicationId definitivo)
- **Fecha**: 2026-12-01
- **Tarea relacionada**: T0.1

## Contexto

El `applicationId` de Android es **permanente** en Google Play: no se puede cambiar una vez publicada la app, y cambiarlo
obliga a publicar otra app distinta (sin usuarios, reseñas ni actualizaciones). Por eso se fija después de comprobar la
marca y de tener el dominio (plan, decisión C4).

Hoy `app.config.ts` usa `app.evocoach` de forma **provisional** y bloquea la variante `production` mientras
`BASE_APPLICATION_ID_CONFIRMED` sea `false`. Las variantes `development` (`.dev`) y `staging` (`.staging`) nunca se
publican y se pueden renombrar sin coste.

El dominio, además del `applicationId`, lo necesitan:

- el SMTP propio de la UE con SPF/DKIM/DMARC (T2.6);
- los App Links y `assetlinks.json` (T3.2);
- la web estática con la política de privacidad y la solicitud de borrado (T9.8);
- los datos de contacto de la ficha de Google Play (T0.2).

## Decisión

> Se rellena al cerrar T0.1. Hasta entonces el ADR sigue en «Propuesta» y `BASE_APPLICATION_ID_CONFIRMED` en `false`.
>
> 2026-12-02: se mantiene el nombre «evocoach» de forma provisional. La búsqueda de marca halló una denominativa idéntica
> registrada en Francia (ver más abajo): la decisión de nombre y de `applicationId` espera a la consulta de T0.14 y la
> variante `production` sigue bloqueada hasta entonces.

| Campo                | Valor                                                                  |
| -------------------- | ---------------------------------------------------------------------- |
| Nombre comercial     | _por decidir_                                                          |
| Dominio              | `evocoach.es`, en propiedad (2026-12-02); falta anotar registrador, fecha de compra y de caducidad |
| `applicationId` base | _por decidir_ (convención: el dominio propio escrito al revés = `es.evocoach`; hoy el provisional es `app.evocoach`) |
| Variantes            | `<id>.dev`, `<id>.staging`; la de producción es `<id>` sin sufijo      |
| Nombre en tiendas    | _por decidir_ (≤ 30 caracteres en Google Play)                         |

Reglas del `applicationId` de Android: al menos dos segmentos separados por puntos, cada uno empieza por letra y solo
admite letras, números y guiones bajos (los guiones del dominio pasan a `_`). Ejemplos de la convención: `evocoach.app`
→ `app.evocoach`; `evocoach.com` → `com.evocoach`.

### Búsqueda de marca (T0.1)

Clases de Niza relevantes: **9** (software y aplicaciones), **42** (software como servicio), **44** (asesoramiento
dietético y nutricional), **41** (entrenamiento físico y fitness). Anotar fecha y resultado de cada búsqueda.

| Fuente                                             | Clases consultadas | Fecha | Resultado |
| -------------------------------------------------- | ------------------ | ----- | --------- |
| OEPM — Localizador de marcas                       | 9, 41, 42, 44      |       |           |
| EUIPO — eSearch plus                               | 9, 41, 42, 44      |       |           |
| TMview (conjunto de oficinas, incluye la OMPI)     | todas (sin filtro) | 2026-12-02 | «evocoach», búsqueda aproximada: 20 resultados en 11 oficinas. **Una coincidencia exacta**: denominativa «evocoach» REGISTRADA en Francia (INPI), solicitada el 2023-10-05, clases 9, 35, 41 y 42, titular persona física. Ninguna en la EUIPO ni en España con ese nombre exacto. El resto son variantes (ENOCOACH, AVOCOACH, ECOCOACH, «ecocoach Smart Home Energy», esta última en la UE, clases 9 y 42, sector energía del hogar). |
| Google Play y App Store (nombres parecidos)        | —                  |       |           |
| Buscador web (nombre y variantes fonéticas)        | —                  | 2026-12-02 | Sin ninguna app ni web llamada «evocoach». Nombres cercanos en el mismo sector: Evobody (software para entrenadores), Evolve Coach y Evoach. |

Criterio: un nombre idéntico o confundible en las clases 9, 41, 42 o 44 con una marca vigente en España o en la UE es un
motivo para cambiar de nombre **antes** de comprar el dominio y crear el `applicationId`. Esto no es asesoramiento
jurídico: el resultado se contrasta con la gestoría o el abogado (T0.14).

## Alternativas descartadas

| Opción                                                      | Por qué no                                                                                                      |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Confirmar `app.evocoach` hoy, sin dominio ni búsqueda       | El id es permanente: si la marca choca o el dominio no está disponible habría que publicar otra app.            |
| Usar un id sin dominio propio (`com.github.<usuario>…`)     | Liga la app a una cuenta personal, no permite App Links verificables y obligaría a cambiarlo al constituir empresa. |

## Consecuencias

Al aceptar este ADR:

1. En `app.config.ts`: poner `BASE_APPLICATION_ID` al valor definitivo y `BASE_APPLICATION_ID_CONFIRMED = true`;
   `__tests__/app-config.test.ts` ya cubre las dos ramas.
2. Actualizar la fila 0001 de `docs/adr/README.md` a «Aceptada» y el estado de este fichero.
3. Solo entonces se puede lanzar un build `production` (el keystore de Android queda ligado al id) y crear la app en
   Play Console.
4. T3.2 usará el id y la huella SHA-256 de la firma para `assetlinks.json`.

Revertir tras publicar no es posible: el coste de equivocarse es una app nueva. De ahí que se haga antes.
