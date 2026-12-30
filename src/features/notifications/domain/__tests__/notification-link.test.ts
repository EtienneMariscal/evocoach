import {
  knownDestination,
  noticeDestination,
  parseNotificationData,
  reminderDestination,
} from '../notification-link';

const ID = '3f1c1a52-6d0e-4a57-9a55-0c5a2f1b7e01';

describe('parseNotificationData', () => {
  it('un aviso del servidor es su id y su tipo', () => {
    expect(parseNotificationData({ notificationId: ID, type: 'plan_published' })).toEqual({
      kind: 'notice',
      id: ID,
      type: 'plan_published',
    });
  });

  it.each([
    ['sin tipo (de una versión anterior del servidor)', { notificationId: ID }],
    ['con un tipo que no es un texto', { notificationId: ID, type: 7 }],
  ])('uno %s sigue siendo un aviso', (_name, data) => {
    expect(parseNotificationData(data)).toEqual({ kind: 'notice', id: ID, type: null });
  });

  it.each(['meal', 'workout', 'weight', 'checkin'])('un recordatorio (%s) es su tipo', (kind) => {
    expect(parseNotificationData({ reminder: kind })).toEqual({ kind: 'reminder', reminder: kind });
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['un texto', 'hola'],
    ['un objeto vacío', {}],
    ['un id que no es un identificador', { notificationId: '../professional' }],
    ['un id numérico', { notificationId: 7 }],
    ['un recordatorio desconocido', { reminder: 'agua' }],
    ['una dirección, que nunca se abre', { url: 'https://example.com' }],
  ])('%s no lleva a ningún sitio', (_name, data) => {
    expect(parseNotificationData(data)).toBeNull();
  });
});

describe('reminderDestination', () => {
  it.each([
    ['meal', { zone: 'client', tab: '/client' }],
    ['workout', { zone: 'client', tab: '/client' }],
    ['weight', { zone: 'client', screen: '/client/weight/new' }],
    ['checkin', { zone: 'client', tab: '/client/check-in' }],
  ] as const)('%s', (kind, destination) => {
    expect(reminderDestination(kind)).toEqual(destination);
  });
});

describe('knownDestination', () => {
  it.each([
    ['plan_published', { zone: 'client', tab: '/client/plan' }],
    ['invitation_redeemed', { zone: 'professional', tab: '/professional/clients' }],
    ['checkin_due', null],
    ['client_inactive', null],
    ['chat_message', null],
    [null, null],
  ])('%s', (type, destination) => {
    expect(knownDestination(type)).toEqual(destination);
  });
});

describe('noticeDestination', () => {
  it('un check-in pendiente abre SU formulario', () => {
    expect(noticeDestination({ kind: 'checkin_due', payload: { checkin_id: ID } })).toEqual({
      zone: 'client',
      screen: { pathname: '/client/checkin/[id]', params: { id: ID } },
    });
  });

  it('un plan publicado abre la pestaña Plan', () => {
    expect(noticeDestination({ kind: 'plan_published', payload: { plan_id: ID } })).toEqual({
      zone: 'client',
      tab: '/client/plan',
    });
  });

  it('un cliente inactivo abre SU ficha', () => {
    expect(noticeDestination({ kind: 'client_inactive', payload: { client_id: ID } })).toEqual({
      zone: 'professional',
      screen: { pathname: '/professional/client/[id]', params: { id: ID } },
    });
  });

  it('un código canjeado abre la lista de clientes', () => {
    expect(noticeDestination({ kind: 'invitation_redeemed', payload: {} })).toEqual({
      zone: 'professional',
      tab: '/professional/clients',
    });
  });

  it.each([
    ['un check-in sin su id', { kind: 'checkin_due', payload: { client_id: ID } }],
    ['un check-in con un id raro', { kind: 'checkin_due', payload: { checkin_id: 'nuevo' } }],
    ['un cliente sin su id', { kind: 'client_inactive', payload: { checkin_id: ID } }],
    ['un cliente con un id raro', { kind: 'client_inactive', payload: { client_id: '..' } }],
    ['un tipo de una versión posterior', { kind: 'chat_message', payload: { client_id: ID } }],
  ])('%s no lleva a ningún sitio', (_name, notice) => {
    expect(noticeDestination(notice)).toBeNull();
  });
});
