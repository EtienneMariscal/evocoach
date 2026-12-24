import fs from 'node:fs';
import path from 'node:path';

import { darkTheme, lightTheme } from '@/ui/theme/themes';

import appJson from '../app.json';

const root = path.resolve(__dirname, '..');

/** Ancho, alto y si lleva transparencia, leídos de la cabecera del PNG. */
function readPng(file: string): { width: number; height: number; hasAlpha: boolean } {
  const header = fs.readFileSync(path.join(root, file)).subarray(0, 26);
  expect(header.toString('latin1', 1, 4)).toBe('PNG');
  return {
    width: header.readUInt32BE(16),
    height: header.readUInt32BE(20),
    hasAlpha: [4, 6].includes(header.readUInt8(25)),
  };
}

function pluginOptions(name: string): Record<string, unknown> {
  const plugin = appJson.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === name);
  return (Array.isArray(plugin) ? plugin[1] : {}) as Record<string, unknown>;
}

describe('iconos de la app (ADR 0086)', () => {
  const { icon, android } = appJson.expo;
  const splash = pluginOptions('expo-splash-screen');
  const notifications = pluginOptions('expo-notifications');

  it('el icono y las capas del icono adaptable son cuadrados de 1024', () => {
    const { foregroundImage, monochromeImage } = android.adaptiveIcon;
    for (const file of [icon, foregroundImage, monochromeImage]) {
      expect(readPng(file)).toMatchObject({ width: 1024, height: 1024 });
    }
  });

  it('el icono de los avisos mide 96 × 96 y tiene transparencia, como pide Android', () => {
    expect(readPng(notifications.icon as string)).toEqual({
      width: 96,
      height: 96,
      hasAlpha: true,
    });
  });

  it('la pantalla de carga usa el fondo de cada tema: así no hay un fogonazo al entrar', () => {
    const dark = splash.dark as Record<string, string>;

    expect(splash.backgroundColor).toBe(lightTheme.color.bg.canvas);
    expect(dark.backgroundColor).toBe(darkTheme.color.bg.canvas);
    expect(readPng(splash.image as string).hasAlpha).toBe(true);
    expect(readPng(dark.image as string).hasAlpha).toBe(true);
  });

  it('el fondo del icono es el del tema oscuro', () => {
    expect(android.adaptiveIcon.backgroundColor).toBe(darkTheme.color.bg.canvas);
  });
});
