# 0001 · Nombre, dominio y applicationId

- **Estado**: Aceptada para el dominio y el `applicationId` (2026-12-19). El nombre visible sigue pendiente de la consulta
  de T0.14 por la marca francesa.
- **Fecha**: 2026-12-01 (aceptada el 2026-12-19)
- **Tarea relacionada**: T0.1

## Contexto

El `applicationId` de Android es **permanente** en Google Play: no se puede cambiar una vez publicada la app, y cambiarlo
obliga a publicar otra app distinta (sin usuarios, reseñas ni actualizaciones). Por eso se fija después de comprobar la
marca y de tener el dominio (plan, decisión C4).

Hasta el 2026-12-19, `app.config.ts` usaba `app.evocoach` de forma **provisional** y bloqueaba la variante `production`
(`BASE_APPLICATION_ID_CONFIRMED = false`). Las variantes `development` (`.dev`) y `staging` (`.staging`) nunca se publican
y se pueden renombrar sin coste.

El dominio, además del `applicationId`, lo necesitan:

- el SMTP propio de la UE con SPF/DKIM/DMARC (T2.6);
- los App Links y `assetlinks.json` (T3.2);
- la web estática con la política de privacidad y la solicitud de borrado (T9.8);
- los datos de contacto de la ficha de Google Play (T0.2).

## Decisión

> 2026-12-02: se mantiene el nombre «evocoach» de forma provisional. La búsqueda de marca halló una denominativa idéntica
> registrada en Francia (ver más abajo).
>
> 2026-12-19: el usuario crea la app en Play Console con **`es.evocoach`** (el dominio `evocoach.es` escrito al revés) y
> fija así el `applicationId`. La marca francesa afecta al **nombre visible** (app y ficha de Play), que se puede cambiar
> después; el id apenas se ve (solo en la dirección de la ficha) y no se puede cambiar. Por eso el id se fija ya y el
> nombre sigue esperando a la consulta de T0.14. La variante `production` deja de estar bloqueada en `app.config.ts`.

| Campo                | Valor                                                                  |
| -------------------- | ---------------------------------------------------------------------- |
| Nombre comercial     | «evocoach», provisional hasta la consulta de T0.14                     |
| Dominio              | `evocoach.es`, en propiedad (2026-12-02), con DNS y correo de entrada en OVH; web en Vercel (`www.evocoach.es`, sin indexar) y correo de Auth por Resend; falta anotar la fecha de caducidad |
| `applicationId` base | **`es.evocoach`** (2026-12-19, app creada en Play Console)            |
| Variantes            | `es.evocoach.dev`, `es.evocoach.staging`; la de producción es `es.evocoach` |
| Nombre en tiendas    | _por decidir_ con el nombre comercial (≤ 30 caracteres en Google Play) |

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
| Confirmar `app.evocoach` (el provisional)                   | No sigue la convención: el dominio propio es `evocoach.es`, no `evocoach.app`.                                  |
| Esperar a la gestoría para fijar también el id              | La marca afecta al nombre visible, que se puede cambiar; esperar retrasaba Play Console y la prueba cerrada.     |
| Usar un id sin dominio propio (`com.github.<usuario>…`)     | Liga la app a una cuenta personal, no permite App Links verificables y obligaría a cambiarlo al constituir empresa. |

## Consecuencias

Hecho al aceptar este ADR (2026-12-19):

1. `app.config.ts` usa `BASE_APPLICATION_ID = 'es.evocoach'` y ya no tiene el bloqueo de `production`
   (`BASE_APPLICATION_ID_CONFIRMED` desaparece); `__tests__/app-config.test.ts` fija el valor literal para que no cambie
   por accidente.
2. Los flujos de Maestro (`e2e/`) usan `es.evocoach.dev`.

Lo que trae consigo:

- **Las variantes `development` y `staging` son apps nuevas para Android.** Las instaladas con `app.evocoach.*` no se
  actualizan: hay que desinstalarlas e instalar una build nueva de cada una (gasta cuota de EAS, con permiso). EAS crea un
  keystore nuevo para cada id la primera vez.
- **Un build `production` ya se puede evaluar**, pero el entorno `production` de EAS no tiene variables: sin el Supabase de
  producción la app arrancaría en la pantalla de fallo. Se lanza solo con permiso expreso.
- **El id queda atado al subir el primer AAB** a Play Console (con la firma de Play: clave generada por Google).
- T3.2 usará el id y la huella SHA-256 de la firma de Play para `assetlinks.json` (ADR 0026).

Revertir tras publicar no es posible: el coste de equivocarse es una app nueva. De ahí que se haga antes.
