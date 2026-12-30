import { Platform } from 'react-native';

/**
 * Xiaomi (también Redmi y POCO) no arranca una app cerrada si su «Inicio automático» está apagado, y lo está de fábrica: la alarma de un
 * recordatorio salta, pero el aviso no se enseña (visto en un POCO el 2026-12-30, ADR 0103). La app no puede saber si está encendido ni
 * encenderlo: solo puede decirlo.
 */
export function mayBlockAutostart(): boolean {
  return Platform.OS === 'android' && Platform.constants.Manufacturer.toLowerCase() === 'xiaomi';
}
