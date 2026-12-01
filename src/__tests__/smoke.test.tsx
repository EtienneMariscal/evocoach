import { render, screen } from '@testing-library/react-native';

import Index from '@/app/index';
import '@/core/i18n';
import { ThemeProvider } from '@/ui/theme';

describe('smoke', () => {
  it('resuelve el alias @/ y renderiza la pantalla provisional', async () => {
    await render(
      <ThemeProvider>
        <Index />
      </ThemeProvider>,
    );

    expect(screen.getByText('evocoach')).toBeTruthy();
  });
});
