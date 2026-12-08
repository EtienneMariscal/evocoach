import { onlineManager, useQuery, type QueryClient } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react-native';

import { AppError } from '@/core/errors';
import '@/core/i18n';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { Text } from '@/ui/primitives';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { QueryStatus } from '../QueryStatus';

let client: QueryClient;

/** Una consulta con la pantalla mínima que la usa: `QueryStatus` mientras no hay datos y «listo» cuando los hay. */
function Probe({ read }: { read: () => Promise<string> }) {
  const query = useQuery({ queryKey: ['probe'], queryFn: read });
  return query.data === undefined ? (
    <QueryStatus query={query} loadingMessage="Cargando lo mío…" retryLabel="Otra vez" />
  ) : (
    <Text>listo</Text>
  );
}

const show = (read: () => Promise<string>) =>
  renderThemed(
    <QueryTestProvider client={client}>
      <Probe read={read} />
    </QueryTestProvider>,
  );

beforeEach(() => {
  mockNativeSettings();
  client = createTestQueryClient();
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('QueryStatus', () => {
  it('mientras lee dice lo que carga, con el texto que le pasan', async () => {
    await show(() => new Promise<string>(() => undefined));

    const loading = await screen.findByText('Cargando lo mío…');
    expect(loading).toBeOnTheScreen();
    // El «cargando» también se anuncia al aparecer.
    expect(loading.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('si falla, dice por qué con el texto de su código (anunciado) y «Reintentar» lo vuelve a pedir', async () => {
    const read = jest.fn().mockRejectedValueOnce(new AppError('forbidden')).mockResolvedValue('ok');

    await show(read);

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(screen.getByRole('alert').props.accessibilityLiveRegion).toBe('polite');
    expect(screen.queryByText('Cargando lo mío…')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Otra vez' }));

    expect(await screen.findByText('listo')).toBeOnTheScreen();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('sin red lo dice como «sin conexión» y con «Reintentar», nunca como «cargando»', async () => {
    onlineManager.setOnline(false);

    await show(() => Promise.resolve('ok'));

    expect(
      await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Cargando lo mío…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Otra vez' })).toBeOnTheScreen();
  });
});
