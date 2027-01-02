# Avisar a todas las cuentas

Para lo que los términos prometen avisar **30 días antes**: un cambio importante en ellos, quitar una función si perjudica a alguien y cerrar evocoach. Sirve también para un corte programado. No es para publicidad. Si ha habido una brecha de datos, sigue
[`incidente.md`](incidente.md) §4.

Hacen falta las dos cosas: la app y el correo. Las decisiones están en el ADR 0115.

## 1. Publicarlo en la app

En el editor SQL del panel de Supabase, con tu texto:

```sql
select private.announce(
  'Cambian los términos de uso',
  'Los nuevos valen desde el 1 de marzo de 2027. Lo principal: …

Si no estás de acuerdo, puedes borrar tu cuenta desde Ajustes → Privacidad.',
  'terms'
);
```

**Sale en el momento**, así que léelo dos veces antes. Devuelve el id del aviso: apúntalo.

| Dato | Qué admite |
| --- | --- |
| Título | Hasta 80 caracteres |
| Texto | Hasta 1000, con párrafos. Di qué cambia, desde cuándo y qué puede hacer la persona |
| Enlace | `'terms'`, `'privacy'`, `'support'` o `null` |
| A quién | `null` (todos), `'client'` o `'professional'` |
| Días que se ve | 60 si no dices nada; como mucho, 365 |

Los dos últimos van detrás del enlace: `…, 'terms', 'client', 30)`.

## 2. Mandar el correo

1. Saca la lista y descárgala como CSV:

   ```sql
   select email from private.announcement_recipients('<id>');
   ```

2. En [Resend](https://resend.com/audience), sube el CSV a los contactos y ponlos en un segmento.
3. Crea un envío (*Broadcast*) a ese segmento, desde una dirección de `evocoach.es` que alguien lea, con el mismo texto. El editor propone un enlace para darse de baja: no lo pongas. Esto es un aviso del servicio, y quien se diera de baja no recibiría el
   siguiente.
4. Mándate antes una prueba y mira que no llegue a la carpeta de no deseado.
5. Cuando haya salido, borra de Resend los contactos y el segmento, y borra el CSV de tu ordenador: son los correos de todos.

El plan gratuito de Resend llega a 1000 contactos al mes (mirado el 2 de enero de 2027).

## 3. Ver quién lo ha leído

```sql
select count(*) as cuentas, count(read_at) as leido from private.announcement_recipients('<id>');
```

La fecha de cada uno está en `read_at`. Guarda en la carpeta privada la fecha del envío y una copia del correo: es lo que demuestra que se avisó.

## 4. Corregirlo o quitarlo

```sql
update private.announcements set body = '…' where id = '<id>';
```

```sql
update private.announcements set ends_at = now() where id = '<id>';
```

Con la segunda deja de verse y se conserva quién lo leyó. Si la corrección es importante, publica otro: quien ya pulsó «Entendido» no lo vuelve a ver.
