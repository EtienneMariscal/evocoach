import { QueryClient } from '@tanstack/react-query';

import { clearCheckinDraft, readCheckinDraft, saveCheckinDraft } from '../checkin-draft';
import { checkinDraftKey } from '../use-checkins';

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient();
});

describe('checkinDraftKey', () => {
  it('cuelga de la familia de check-ins de la cuenta', () => {
    expect(checkinDraftKey('cli-1')).toEqual(['checkins', 'cli-1', 'draft']);
    expect(checkinDraftKey('cli-1')).not.toEqual(checkinDraftKey('cli-2'));
  });
});

describe('borrador del check-in', () => {
  it('sin nada guardado no hay borrador', () => {
    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
  });

  it('lo que se guarda se lee igual, para ese check-in', () => {
    saveCheckinDraft(client, 'cli-1', 'c-1', { q1: 7, q2: '72,5', q3: ['A'], q4: null });

    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toEqual({
      q1: 7,
      q2: '72,5',
      q3: ['A'],
      q4: null,
    });
  });

  it('el borrador de otro check-in no se lee', () => {
    saveCheckinDraft(client, 'cli-1', 'c-0', { q1: 7 });

    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
  });

  it('el borrador de otra cuenta no se lee', () => {
    saveCheckinDraft(client, 'cli-2', 'c-1', { q1: 7 });

    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
  });

  it('guardar de nuevo sustituye al anterior (uno por cuenta)', () => {
    saveCheckinDraft(client, 'cli-1', 'c-1', { q1: 7 });
    saveCheckinDraft(client, 'cli-1', 'c-2', { q9: 'x' });

    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
    expect(readCheckinDraft(client, 'cli-1', 'c-2')).toEqual({ q9: 'x' });
  });

  it('lo guardado con otra forma (de otra versión o dañado) no es un borrador', () => {
    client.setQueryData(checkinDraftKey('cli-1'), { checkinId: 'c-1', fields: 'no' });
    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();

    client.setQueryData(checkinDraftKey('cli-1'), 'texto');
    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();

    client.setQueryData(checkinDraftKey('cli-1'), { fields: {} });
    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
  });

  it('borrarlo quita solo esa consulta, no las que cuelgan de su clave', () => {
    saveCheckinDraft(client, 'cli-1', 'c-1', { q1: 7 });
    client.setQueryData([...checkinDraftKey('cli-1'), 'otra'], 'dato');

    clearCheckinDraft(client, 'cli-1');

    expect(client.getQueryData([...checkinDraftKey('cli-1'), 'otra'])).toBe('dato');
  });

  it('borrarlo quita la consulta entera (el volcado a disco ya no lo lleva)', () => {
    saveCheckinDraft(client, 'cli-1', 'c-1', { q1: 7 });
    saveCheckinDraft(client, 'cli-2', 'c-1', { q1: 8 });

    clearCheckinDraft(client, 'cli-1');

    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
    expect(client.getQueryCache().find({ queryKey: checkinDraftKey('cli-1') })).toBeUndefined();
    expect(readCheckinDraft(client, 'cli-2', 'c-1')).toEqual({ q1: 8 });
  });
});
