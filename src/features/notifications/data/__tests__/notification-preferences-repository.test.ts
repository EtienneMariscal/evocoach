import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { notificationPreferencesRepository } from '../notification-preferences-repository';

jest.unmock('@/features/notifications/data/notification-preferences-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

const COLUMNS = 'kind, enabled, quiet_start, quiet_end';
const ROWS = [
  { kind: 'plan_published', enabled: true, quiet_start: '22:00:00', quiet_end: '08:00:00' },
  { kind: 'checkin_due', enabled: false, quiet_start: null, quiet_end: null },
];
const PREFERENCES = [
  { kind: 'plan_published', enabled: true, quiet: { start: '22:00', end: '08:00' } },
  { kind: 'checkin_due', enabled: false, quiet: null },
] as const;

let reply: Reply;
let from: jest.Mock;
let readSelect: jest.Mock;
let eq: jest.Mock;
let inKinds: jest.Mock;
let upsert: jest.Mock;
let savedSelect: jest.Mock;

beforeEach(() => {
  reply = { data: ROWS, error: null };
  inKinds = jest.fn(() => Promise.resolve(reply));
  eq = jest.fn(() => ({ in: inKinds }));
  readSelect = jest.fn(() => ({ eq }));
  savedSelect = jest.fn(() => Promise.resolve(reply));
  upsert = jest.fn(() => ({ select: savedSelect }));
  from = jest.fn(() => ({ select: readSelect, upsert }));
  jest
    .mocked(getSupabase)
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('notificationPreferencesRepository.read', () => {
  it('lee solo las filas propias de los tipos pedidos', async () => {
    await expect(
      notificationPreferencesRepository.read('u-1', ['plan_published', 'checkin_due']),
    ).resolves.toEqual(PREFERENCES);

    expect(from).toHaveBeenCalledWith('notification_preferences');
    expect(readSelect).toHaveBeenCalledWith(COLUMNS);
    expect(eq).toHaveBeenCalledWith('user_id', 'u-1');
    expect(inKinds).toHaveBeenCalledWith('kind', ['plan_published', 'checkin_due']);
  });

  it('sin filas da una lista vacía', async () => {
    reply = { data: [], error: null };
    await expect(
      notificationPreferencesRepository.read('u-1', ['client_inactive']),
    ).resolves.toEqual([]);
  });

  it.each([
    ['null', null],
    ['un tipo desconocido', [{ ...ROWS[0], kind: 'otro' }]],
    ['una hora con otra forma', [{ ...ROWS[0], quiet_start: 'noche' }]],
    ['un activado que no es booleano', [{ ...ROWS[0], enabled: null }]],
  ])('una respuesta rara (%s) es «unknown»', async (_name, data) => {
    reply = { data, error: null };
    await expect(
      notificationPreferencesRepository.read('u-1', ['plan_published']),
    ).rejects.toMatchObject({ code: 'unknown' });
  });
});

describe('notificationPreferencesRepository.save', () => {
  it('las guarda todas en una petición y devuelve lo guardado', async () => {
    await expect(notificationPreferencesRepository.save('u-1', PREFERENCES)).resolves.toEqual(
      PREFERENCES,
    );

    expect(from).toHaveBeenCalledWith('notification_preferences');
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      [
        {
          user_id: 'u-1',
          kind: 'plan_published',
          enabled: true,
          quiet_start: '22:00',
          quiet_end: '08:00',
        },
        {
          user_id: 'u-1',
          kind: 'checkin_due',
          enabled: false,
          quiet_start: null,
          quiet_end: null,
        },
      ],
      { onConflict: 'user_id,kind' },
    );
    expect(savedSelect).toHaveBeenCalledWith(COLUMNS);
  });

  it('un fallo sale como AppError, sin el mensaje del servidor', async () => {
    reply = { data: null, error: { code: '23514', message: 'Failing row contains (Ana Pérez)' } };
    const error: unknown = await notificationPreferencesRepository
      .save('u-1', PREFERENCES)
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'validation' });
    expect(String(error)).not.toContain('Ana');
  });
});
