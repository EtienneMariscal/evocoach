/**
 * Dibuja los iconos de la app a partir de `assets/brand/evocoach-mark.svg` (ADR 0086). Uso: `npm run icons`.
 * `sharp` es el de la web (viene con Astro), para no añadir una dependencia a la app: antes, `npm --prefix web ci`.
 */
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(new URL('../web/package.json', import.meta.url))('sharp');
const root = new URL('../', import.meta.url);

/** Fondo del icono: `bg.canvas` del tema oscuro. */
const CANVAS = '#0F1115';
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

const mark = readFileSync(new URL('assets/brand/evocoach-mark.svg', root), 'utf8');

function replaceOnce(text, from, to) {
  if (text.split(from).length !== 2) {
    throw new Error(`evocoach-mark.svg ya no contiene «${from}» una sola vez: revisa este script.`);
  }
  return text.replace(from, to);
}

/** Sobre fondo claro el degradado original no se ve: se oscurece. */
const lightMark = replaceOnce(replaceOnce(mark, '#19B5DC', '#06607A'), '#D4FF3A', '#12B3A0');
const whiteMark = replaceOnce(mark, 'fill="url(#advance)"', 'fill="#FFFFFF"');

/** `width` es la parte del lienzo que ocupa el SVG entero (el símbolo llena el 93 % de su ancho). */
async function render(file, svg, { size, width, background = TRANSPARENT }) {
  const markSize = Math.round(size * width);
  const input = await sharp(Buffer.from(svg), { density: 72 * Math.ceil(markSize / 100) })
    .resize(markSize, markSize)
    .png()
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input, gravity: 'centre' }])
    .png({ compressionLevel: 9 })
    .toFile(fileURLToPath(new URL(`assets/images/${file}`, root)));
}

// Icono adaptable: Android puede recortar lo que quede fuera de un círculo de 66 dp en un lienzo de 108 dp (el 61 %).
// Con el 50 % del ancho, la diagonal del símbolo es el 58 %: cabe con cualquier forma de icono.
const ADAPTIVE = { size: 1024, width: 0.5 };
const SPLASH = { size: 800, width: 1 };

await Promise.all([
  render('icon.png', mark, { size: 1024, width: 0.68, background: CANVAS }),
  render('android-icon-foreground.png', mark, ADAPTIVE),
  render('android-icon-monochrome.png', whiteMark, ADAPTIVE),
  render('splash-icon.png', lightMark, SPLASH),
  render('splash-icon-dark.png', mark, SPLASH),
  // Android solo usa la transparencia de este icono y lo tiñe con `color` (app.json): todo lo que se ve tiene que ser blanco.
  render('notification-icon.png', whiteMark, { size: 96, width: 0.92 }),
]);
