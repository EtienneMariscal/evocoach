import { planLifecycle } from '../plan-lifecycle';

describe('planLifecycle', () => {
  it('un borrador de un cliente se publica por primera vez y no se archiva', () => {
    expect(planLifecycle({ clientId: 'cli-1', status: 'draft' })).toEqual({
      publish: 'first',
      archive: false,
    });
  });

  it('un plan activo permite publicar los cambios y archivarlo', () => {
    expect(planLifecycle({ clientId: 'cli-1', status: 'active' })).toEqual({
      publish: 'changes',
      archive: true,
    });
  });

  it('un plan archivado es histórico: no admite nada', () => {
    expect(planLifecycle({ clientId: 'cli-1', status: 'archived' })).toEqual({
      publish: null,
      archive: false,
    });
  });

  it('una plantilla no se publica ni se archiva, esté como esté', () => {
    for (const status of ['draft', 'active', 'archived'] as const) {
      expect(planLifecycle({ clientId: null, status })).toEqual({ publish: null, archive: false });
    }
  });
});
