import { accessKind } from '../access';

describe('accessKind', () => {
  it.each(['view_client', 'view_measurements', 'view_checkin', 'view_photo'])(
    '%s se conoce',
    (action) => {
      expect(accessKind(action)).toBe(action);
    },
  );

  it.each(['export_data', 'view_plans', ''])('«%s» no se esconde: es otro acceso', (action) => {
    expect(accessKind(action)).toBe('other');
  });
});
