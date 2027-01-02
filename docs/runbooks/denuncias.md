# Atender una denuncia

Cualquiera puede denunciar desde la app a su profesional o a su cliente (ADR 0113). Te enteras por el correo de Sentry del vigilante `evocoach-jobs`, entre una y dos horas después. Es el mismo correo que el de un job parado, así que **mira siempre las dos
cosas**. Lo marcado con **[abogado]** está sin revisar.

## 1. Verlas

En el editor SQL del panel de Supabase:

```sql
select * from private.open_reports();
```

```sql
select * from private.job_health();
```

De cada denuncia salen el motivo, el texto, los dos nombres con su correo y, si es de una foto, dónde está (`photo_path`). Si la denuncia es de una foto y `photo_path` sale vacío, la foto ya no existe.

El repositorio es público: nada de esto va a un _issue_, a un PR ni a un mensaje de commit.

## 2. Lo urgente, primero

| Motivo | Qué hacer |
| --- | --- |
| `minor` | Si puede haber abuso sexual de un menor, **no descargues la foto ni la copies**, y no la borres sin preguntar. Avisa a la Policía o a la Guardia Civil **[abogado]** |
| `danger`, `harassment` | Si alguien corre peligro, llama al 112. La ley puede obligarte a avisar también a la policía (art. 18 del Reglamento de Servicios Digitales) **[abogado]** |
| Los demás | Léela con calma |

## 3. Comprobarlo

Mira solo lo que haga falta para decidir: son datos de salud de otra persona.

- **Una foto**: **Storage → progress-photos**, en la ruta de `photo_path`.
- **Un plan o un check-in**: busca por la persona, con el nombre o el día que diga la denuncia.

Compáralo con el apartado 7 de los [términos](../../web/src/legal/terminos.md). En la duda, pregunta por correo a quien denuncia.

## 4. Decidir

| Decisión | Cómo |
| --- | --- |
| No incumple nada | Solo contestar |
| Quitar una foto | Borra el archivo en **Storage** y después su fila: `delete from public.progress_photos where storage_path = '<photo_path>';` |
| Quitar un texto | Pide a quien lo escribió que lo cambie. Si no lo hace o es grave, suspende la cuenta |
| Suspender la cuenta | [`incidente.md`](incidente.md) §2, «Echar a una persona de su cuenta». Lo que escribió se sigue viendo |

Los términos prometen avisar antes de suspender, salvo que haya un riesgo para alguien o lo impida la ley.

## 5. Contestar y cerrar

Escribe a quien denunció: qué has decidido y por qué, y que puede contestarte si no está de acuerdo. Si has quitado algo o suspendido una cuenta, escribe también a la otra persona: qué regla incumple y cómo reclamar. **No le digas quién ha
denunciado.**

Después ciérrala y anota qué has hecho, sin nombres:

```sql
select private.resolve_report('<id>', 'Foto borrada. Contestado a los dos.');
```

Ciérralas todas: mientras quede una abierta, Sentry no manda otro correo, tampoco si se para un job. Se borran solas 12 meses después de cerrarlas.
