import { lightTheme } from '@/ui/theme';

import { activeLabelFits } from '../FloatingTabBar';

const CLIENT_TABS = ['Hoy', 'Plan', 'Progreso', 'Check-in', 'Ajustes'];

const fits = (label: string, tabs: number, width: number, fontScale: number) =>
  activeLabelFits(lightTheme, { label, tabs, width, fontScale });

describe('activeLabelFits', () => {
  it.each(CLIENT_TABS)('«%s» cabe con la letra normal en un móvil de 360 dp', (label) => {
    expect(fits(label, CLIENT_TABS.length, 360, 1)).toBe(true);
  });

  it('en la pantalla más estrecha con la letra al máximo queda solo el icono', () => {
    expect(fits('Progreso', CLIENT_TABS.length, 320, 2)).toBe(false);
  });

  it('con menos pestañas hay más sitio', () => {
    expect(fits('Biblioteca', 4, 360, 2)).toBe(true);
    expect(fits('Biblioteca', 5, 360, 2)).toBe(false);
  });

  it('la letra solo cuenta hasta su tope de la barra', () => {
    expect(fits('Clientes', 4, 360, 1.3)).toBe(fits('Clientes', 4, 360, 2));
  });

  it('en una tableta la barra no pasa del ancho máximo del contenido', () => {
    const long = 'x'.repeat(80);
    expect(fits(long, 4, 2000, 1)).toBe(false);
  });
});
