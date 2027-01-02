// Comprueba que las parejas de colores que usa la landing cumplen WCAG 2.2 AA en el modo oscuro y en el claro.
// Lee los tokens de `src/styles/tokens.css` (primer bloque `:root` = oscuro; el de `prefers-color-scheme: light`
// sobrescribe el claro). Si cambias un color o usas una pareja nueva, añádela a PAIRS. Uso: `npm run contrast`.
import { readFileSync } from 'node:fs';

const CSS = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

const LIGHT_START = CSS.indexOf('@media (prefers-color-scheme: light)');
const LIGHT_END = CSS.indexOf('@media (prefers-reduced-motion');
if (LIGHT_START === -1 || LIGHT_END === -1) {
  throw new Error('tokens.css: no encuentro los bloques de modo claro o de movimiento reducido.');
}

function readTokens(block) {
  const tokens = {};
  for (const match of block.matchAll(/--ec-([a-z-]+):\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

const dark = readTokens(CSS.slice(0, LIGHT_START));
const light = { ...dark, ...readTokens(CSS.slice(LIGHT_START, LIGHT_END)) };

/** @returns {{ r: number, g: number, b: number, a: number }} canales 0-255 y alfa 0-1 */
function parseColor(value) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    const n = Number.parseInt(digits, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgb = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(value);
  if (rgb) {
    return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: rgb[4] === undefined ? 1 : +rgb[4] };
  }
  throw new Error(`Color no reconocido: ${value}`);
}

/** Pinta `top` (con su alfa) sobre `bottom` (opaco). */
function over(top, bottom) {
  return {
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  };
}

function luminance({ r, g, b }) {
  const [R, G, B] = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// [primer plano, fondo, mínimo, uso]. Un fondo con alfa se pinta sobre `bg` (la página).
const PAIRS = [
  ['text', 'bg', 7, 'texto principal sobre la página'],
  ['text', 'surface', 7, 'texto principal sobre una tarjeta'],
  ['logo', 'bg', 7, 'logotipo'],
  ['text-secondary', 'bg', 4.5, 'texto secundario sobre la página'],
  ['text-secondary', 'surface', 4.5, 'texto secundario sobre una tarjeta'],
  ['text-secondary', 'accent-tint', 4.5, 'texto secundario sobre el aviso de estado'],
  ['accent-strong', 'bg', 4.5, 'enlaces y etiquetas sobre la página'],
  ['accent-strong', 'surface', 4.5, 'etiquetas sobre una tarjeta'],
  ['accent-strong', 'surface-elevated', 3, 'iconos sobre su círculo (no es texto)'],
  [
    'on-accent',
    'accent-strong',
    4.5,
    'texto del enlace «saltar al contenido» y del botón de contacto',
  ],
  ['accent', 'bg', 3, 'anillo completado (no es texto)'],
  ['accent', 'surface', 3, 'viñetas dentro de una tarjeta (no es texto)'],
  ['progress-neutral', 'track', 3, 'anillo neutro sobre su pista (no es texto)'],
];

let failures = 0;

for (const [mode, tokens] of [
  ['oscuro', dark],
  ['claro', light],
]) {
  const page = parseColor(tokens.bg);
  const solid = (name, under) => over(parseColor(tokens[name]), under ?? page);
  for (const [fg, bg, min, use] of PAIRS) {
    const background = solid(bg);
    const foreground = solid(fg, background);
    const value = ratio(foreground, background);
    const ok = value >= min;
    if (!ok) failures += 1;
    console.log(
      `${ok ? 'ok  ' : 'FALLA'} [${mode}] ${fg} sobre ${bg}: ${value.toFixed(2)}:1 (mínimo ${min}) — ${use}`,
    );
  }
}

if (failures > 0) {
  console.error(`\n${failures} pareja(s) de colores no cumplen el contraste mínimo.`);
  process.exit(1);
}
console.log('\nContraste correcto en las dos paletas.');
