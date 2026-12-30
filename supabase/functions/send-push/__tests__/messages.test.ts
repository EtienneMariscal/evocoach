import { PUSH_CHANNEL_ID } from '@/core/notifications/push-device';

import { CHANNEL_ID, pushText, toExpoMessage, TTL_SECONDS } from '../messages';

// El adaptador de la app importa `expo-notifications`: aquí solo interesa el nombre del canal.
jest.unmock('@/core/notifications/push-device');
jest.mock('expo-notifications', () => ({ AndroidImportance: { DEFAULT: 5 } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null } }));

/** Los tipos del enum `notification_kind` de la base (migración 001). */
const KINDS = [
  'checkin_due',
  'plan_published',
  'client_inactive',
  'invitation_redeemed',
  'reminder',
];

const HEALTH_WORDS = /peso|medida|dieta|calor|kcal|foto|macro|grasa|proteína|entreno/i;

describe('el texto de cada aviso', () => {
  it.each(KINDS)('el tipo «%s» tiene su título y su texto', (kind) => {
    const text = pushText(kind);

    expect(text.title).not.toBe('');
    expect(text.body).not.toBe('');
    expect(text).not.toEqual(pushText('otro'));
  });

  it('cada tipo dice algo distinto', () => {
    expect(new Set(KINDS.map((kind) => pushText(kind).title)).size).toBe(KINDS.length);
  });

  it.each([...KINDS, 'otro'])('el aviso «%s» no lleva ninguna palabra de salud', (kind) => {
    const { title, body } = pushText(kind);

    expect(`${title} ${body}`).not.toMatch(HEALTH_WORDS);
  });

  it('un tipo sin texto sale genérico en lugar de no salir', () => {
    expect(pushText('algo_nuevo')).toEqual({ title: 'evocoach', body: 'Tienes un aviso nuevo.' });
  });

  it.each(['__proto__', 'constructor', 'toString'])(
    'un nombre de Object (%s) no se confunde con un tipo',
    (kind) => {
      expect(pushText(kind)).toEqual(pushText('otro'));
    },
  );
});

describe('el mensaje que se envía', () => {
  const message = toExpoMessage({
    notificationId: 'n-1',
    kind: 'checkin_due',
    expoToken: 'ExponentPushToken[abcdefghijklmnop]',
  });

  it('lleva el token, el texto del tipo, el canal de la app y caducidad', () => {
    expect(message).toEqual({
      to: 'ExponentPushToken[abcdefghijklmnop]',
      title: 'Tienes un check-in pendiente',
      body: 'Abre evocoach para contestarlo.',
      channelId: 'default',
      ttl: 86_400,
      data: { notificationId: 'n-1', type: 'checkin_due' },
    });
  });

  it('de la fila solo viajan el id y el tipo del aviso (ni persona, ni datos)', () => {
    expect(Object.keys(message.data)).toEqual(['notificationId', 'type']);
  });

  it('el canal es el que crea la app: si no, Android no enseña el aviso', () => {
    expect(CHANNEL_ID).toBe(PUSH_CHANNEL_ID);
  });

  it('caduca en un día, como la cola', () => {
    expect(TTL_SECONDS).toBe(24 * 60 * 60);
  });
});
