import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import '@/core/i18n';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { LegalLink } from '../LegalLink';

let openURL: jest.SpyInstance;

beforeEach(() => {
  mockNativeSettings();
  openURL = jest.spyOn(Linking, 'openURL').mockReset().mockResolvedValue(undefined);
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('LegalLink (T9.8 y T9.1)', () => {
  // Las direcciones van escritas aquí a propósito: son las que Google comprueba y las que sirve la web.
  it.each([
    ['terms', 'Términos de uso', 'https://www.evocoach.es/terminos'],
    ['privacy', 'Política de privacidad', 'https://www.evocoach.es/privacidad'],
    ['support', 'Ayuda y contacto', 'https://www.evocoach.es/soporte'],
  ] as const)('«%s» abre su página en el navegador', async (page, name, url) => {
    await renderThemed(<LegalLink page={page} />);

    const link = screen.getByRole('button', { name });
    expect(link.props.accessibilityHint).toBe('Se abre en el navegador.');
    await fireEvent.press(link);

    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(url);
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('si no se puede abrir, avisa', async () => {
    openURL.mockRejectedValue(new Error('sin navegador'));
    await renderThemed(<LegalLink page="privacy" />);

    await fireEvent.press(screen.getByRole('button', { name: 'Política de privacidad' }));

    expect(useToastStore.getState().toast).toMatchObject({ messageKey: 'errors:unknown' });
  });
});
