# 0113 · Denunciar desde la app

- **Estado**: Aceptada
- **Fecha**: 2027-01-02
- **Tarea relacionada**: T9.1. Migración 050. Sin dependencias ni módulos nativos.

## Contexto

Google exige a toda app con contenido de sus usuarios una forma de denunciarlo **desde dentro de la app**, y de bloquear a la otra persona ([contenido generado por usuarios](https://support.google.com/googleplay/android-developer/answer/9876937)).
Vale también cuando solo lo ven dos personas. evocoach lo es por las fotos, los planes, los check-ins y sus comentarios. Los términos prometían atender avisos, pero solo por correo.

Bloquear ya se puede: terminar el vínculo corta el acceso al momento, y para volver hace falta otro código.

## Decisión

**1. Se denuncia a la otra persona del vínculo**, con un motivo y un texto que dice qué es y dónde está. El cliente entra desde la tarjeta de su profesional en «Hoy»; el profesional, desde la ficha del cliente. Una foto se denuncia además
desde la propia foto, y entonces basta el motivo. Los motivos son los del apartado 7 de los términos.

**2. Denunciar no corta nada.** La pantalla lo dice al terminar y explica cómo terminar el vínculo. A la otra persona no se le avisa, y quien denuncia lee antes que puede imaginárselo: son dos.

**3. Nadie lee las denuncias por la API**, ni siquiera quien las pone. Están en `private.content_reports`, sin permisos para ningún rol. Se atienden a mano en el editor SQL del panel ([`denuncias.md`](../runbooks/denuncias.md)) y se contesta por
correo.

**4. Avisa el vigilante que ya hay** (ADR 0101): da «mal» mientras quede una denuncia abierta, y Sentry manda un correo. No sabe por qué es ni de quién. Otro vigilante costaría dinero, y un correo propio necesitaría una función y una clave nuevas.

**5. Se guardan 12 meses desde que se cierran**, y una abierta no caduca. Se borran antes si se borra cualquiera de las dos cuentas, como todo lo demás. Quedan al menos los 14 días de pausa para atenderla.

**6. Lo que la base no comprueba.** Denunciar vale también con el vínculo terminado, para que cortarlo no sirva de escudo. Y el id de la foto se guarda tal como llega: si la borran mientras se escribe, la denuncia tiene que entrar igual. Al atenderla
solo sale la foto si es de la persona denunciada.

## Consecuencias y límites

- **El correo tarda entre una y dos horas**: el vigilante avisa a la segunda señal mala.
- **Mientras haya una abierta no llega otro correo**, ni por una segunda denuncia ni por un job parado. Por eso la guía pide mirar las dos cosas y cerrar cada denuncia en cuanto se decide.
- Sin el vigilante activado en Vault, no avisa nadie. En producción hay que activarlo antes de abrir la app a nadie.
- No se guarda una copia de lo denunciado. Si lo cambian o lo borran, queda el texto de la denuncia.
- No van en la copia de los datos que se pide en la app, y la política lo dice: hablan también de otra persona. Se piden por correo.
- Topes: 20 denuncias al día por persona. Repetir una igual que sigue abierta no crea otra.
- Con el vínculo terminado ya no hay tarjeta ni ficha, así que tampoco botón: queda el correo. Lo que sí entra es una denuncia que ya se estaba escribiendo.
- Quien escribe un código de invitación ve un nombre antes de tener vínculo. Eso solo se denuncia por correo.
- **Falta verlo en un móvil real.**

## Alternativas descartadas

| Opción | Por qué no |
| ------ | ---------- |
| Un botón en cada plan, check-in y comentario | Muchos botones para algo que casi nadie usará, entre dos personas que se conocen. El texto dice dónde está |
| Abrir el correo con el aviso a medio escribir | Depende de la app de correo del móvil, y no queda constancia |
| Una tabla en `public` con su política de lectura | Nadie tiene que leerla desde la app, y obligaría a meter en la copia de datos lo que se dice de otra persona |
| Cortar el vínculo al denunciar | Archiva el plan y no se deshace: tiene que decidirlo quien denuncia |
