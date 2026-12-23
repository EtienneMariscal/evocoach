# 0086 · Logotipo e iconos: todo sale de un solo SVG

- **Estado**: Aceptada
- **Fecha**: 2026-12-24
- **Tarea relacionada**: el hueco que dejaron el ADR 0020 (iconos de la plantilla de Expo «hasta tener el logotipo») y el ADR 0074 (icono de los avisos)

## Contexto

La app se instalaba con el icono de la plantilla de Expo, y un aviso sin icono propio sale en Android como un cuadrado blanco. El usuario pidió un logotipo sencillo que
hable de avanzar y mejorar, con una imagen de referencia (trazos inclinados que crecen y acaban en flecha, de azul a lima).

## Decisión

**1. El símbolo son tres impulsos**, cada uno más alto que el anterior, y el último es una flecha. Misma inclinación, mismo grosor y misma separación. Es un dibujo propio: la imagen de referencia no se
copia ni se guarda en el repositorio. El degradado va del azul al lima del sistema de diseño (`#19B5DC` → `#D4FF3A`).

**2. Una sola fuente**: `assets/brand/evocoach-mark.svg`. `npm run icons` dibuja desde ahí los PNG de `assets/images/`. No se editan a mano. El script usa el `sharp` de la web, así que la app no gana ninguna
dependencia.

**3. Qué lleva cada sitio:**

| Sitio                        | Dibujo                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| Icono de la app              | Degradado sobre `#0F1115` (el fondo del tema oscuro)                                         |
| Icono adaptable de Android   | El símbolo cabe en el círculo que Android nunca recorta; capa de un solo color para los iconos con el color del sistema |
| Pantalla de carga            | Una en claro y otra en oscuro, con el fondo de cada tema: al entrar no hay un fogonazo       |
| Avisos                       | Silueta blanca de 96 × 96; Android la tiñe con `#0A8FB0`                                     |
| Icono de la web              | El símbolo en un solo color, que se lee mejor a 16 px                                        |

## Consecuencias y límites

- Son recursos nativos: se ven **en la siguiente build**, no antes. **No se ha visto en un móvil.**
- La pantalla de carga sigue el tema del SISTEMA. Quien haya elegido en Ajustes el contrario verá el cambio al entrar.
- Las tres variantes de la app llevan el mismo icono; se distinguen por el nombre («evocoach (Staging)»).
- `app.json` repite tres colores del tema porque no puede importarlo; `__tests__/brand-icons.test.ts` falla si dejan de coincidir.
- iOS usa `icon.png`. El icono por capas de iOS 26 se decide en M12.
- La marca no está registrada ni se ha comprobado si se parece a otra: va con la búsqueda de marca pendiente (ADR 0001).
