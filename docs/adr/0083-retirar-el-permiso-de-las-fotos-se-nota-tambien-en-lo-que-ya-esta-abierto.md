# 0083 · Retirar el permiso de las fotos se nota también en lo que ya está abierto, y corta las nuevas

- **Estado**: Aceptada
- **Fecha**: 2026-12-23
- **Tarea relacionada**: T9.3 («Efecto de retirar el consentimiento de fotos», aceptación: «El profesional deja de verlas al instante»). Migración 036, sin dependencias ni módulos nativos.

## Contexto

La base ya cortaba el acceso: la lectura de `progress_photos` (migración 011) y cada petición del archivo (`request_photo_access`, 023) miran el permiso vigente. Y desde T9.2 el cliente puede retirarlo en
Ajustes → Privacidad. Quedaban dos huecos:

- **El profesional con la pantalla abierta.** La lista se leía al entrar y la foto se quedaba pintada: hasta que saliera, seguía viéndola.
- **Otro móvil del cliente.** El permiso dice «Permito guardar mis fotos de progreso», pero solo lo comprobaba la pantalla con lo que tuviera en memoria: un segundo móvil que lo creyera dado seguía
  guardando.

## Decisiones

**1. La pantalla que está delante vuelve a mirar la lista cada 10 segundos**, y al volver la app a primer plano (`useClientPhotos`). Si la foto ya no está, la lista se vacía y el visor se cierra con «Esa foto
ya no está o ya no puedes verla». Vale igual si el cliente la borra o si termina el vínculo. Leer la lista son metadatos: no pide ningún archivo ni deja accesos registrados, así que mirar una foto un
minuto sigue siendo **un** acceso. Solo pregunta la pantalla que está delante, no la lista que queda debajo del visor.

**2. Una racha de relecturas fallidas avisa una vez**, no cada 10 segundos. Si la persona pulsa «Reintentar» y vuelve a fallar, se le dice.

**3. Sin permiso, la base no guarda más fotos** (trigger `progress_photos_photo_consent`, error `consent_missing`), con la misma regla que los datos de salud (ADR 0082): «retirado» es que la última respuesta
sea que no. No haber respondido sigue permitido, como decidió la 011 y está pendiente del abogado (T0.14, §5.4). La app retira el archivo que acababa de subir y vuelve a leer el permiso, así que en lugar de
un «Guardar» inútil sale otra vez la petición.

**4. Se dice qué significa.** Con el permiso retirado, Privacidad explica que el profesional no puede ver las fotos, que no se guardan nuevas y que las que hay siguen en la cuenta. También que **volver a darlo
las enseña todas**, no solo las nuevas; la petición al guardar una foto dice lo mismo.

## Consecuencias y límites

- «Al instante» es: en la base, en la misma transacción; en una pantalla ya abierta, como mucho 10 segundos.
- Sin red, el móvil del profesional no puede enterarse: la foto que ya estaba pintada se queda hasta que salga o vuelva la conexión.
- Una URL ya firmada vale hasta 60 segundos (ADR 0060). La app no la usa después, pero quien la hubiera copiado podría.
- Una captura de pantalla no se puede deshacer. Impedirla (`FLAG_SECURE`) es T9.12.
- Un archivo subido a Storage por fuera de la app se queda sin fila: lo barre T9.5.
- El permiso sigue sin ir ligado a un profesional concreto (decisión abierta de la 011, T0.14 §5.1).

## Alternativas descartadas

| Opción                                            | Por qué no                                                                                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Supabase Realtime para avisar al profesional      | Una conexión permanente y otra superficie que asegurar para ganar unos segundos en una pantalla que se mira un rato                 |
| Pedir otra URL de la foto cada poco               | Cada petición es un acceso registrado a la vista del cliente: diría que la miró muchas veces                                        |
| Borrar las fotos al retirar el permiso            | Retirar no es pedir el borrado (art. 17): el cliente puede borrarlas una a una, o la cuenta (T9.4)                                  |
| Quitar la política que deja subir a Storage       | El archivo sin fila no lo ve nadie y se barre; con la política, un permiso dado hace un segundo podría rechazar la subida           |
