# Publicar una actualización sin gastar una build

Decisiones en el [ADR 0088](../adr/0088-actualizaciones-sin-build.md).

**Llega a los móviles de todos los que tienen la app de pruebas.** Necesita permiso expreso cada vez.

## Cuándo sirve

- **Sí**: textos, pantallas, cálculos, colores, errores del código de la app.
- **No**: un paquete nativo nuevo, los permisos o la versión de Expo. Hace falta una build (el comando lo detecta y se niega).
- **El icono tampoco**, y si solo se ha redibujado la imagen el comando no lo detecta: publica lo demás y el icono sigue igual hasta la siguiente build.
- Solo la reciben las builds hechas **después** de añadir `expo-updates`.
- Los cambios del servidor (migraciones y funciones) van aparte y **antes**, si la actualización los necesita.

## Publicar

Con `main` al día y sin cambios sueltos. Primero, comprobar sin publicar nada:

```powershell
npm run update:preview -- --dry-run "Qué cambia"
```

Y publicar:

```powershell
npm run update:preview -- "Qué cambia"
```

## Verla en el móvil

1. Abre la app con conexión y espera unos segundos: la descarga sin avisar.
2. Ciérrala del todo (quítala de «apps recientes») y vuelve a abrirla.

## Si sale mal

Lo normal es corregir en `main` y publicar otra. Para volver a la anterior mientras tanto:

```powershell
npx eas-cli update:rollback
```

No vuelvas a una anterior a un cambio de `src/core/offline/database-schema.ts`: esa versión no sabe abrir la base nueva y dejaría de sincronizar.
