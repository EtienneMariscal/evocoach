import { apiErrorSchema } from '@contracts/common';
import { pingRequestSchema, pingResponseSchema } from '@contracts/ping';

describe('contrato ping', () => {
  it('acepta una petición válida', () => {
    const parsed = pingRequestSchema.safeParse({ message: 'hola', localDate: '2026-11-29' });
    expect(parsed.success).toBe(true);
  });

  it.each([
    ['mensaje vacío', { message: '', localDate: '2026-11-29' }],
    ['mensaje demasiado largo', { message: 'x'.repeat(101), localDate: '2026-11-29' }],
    ['fecha con hora', { message: 'hola', localDate: '2026-11-29T10:00:00Z' }],
    ['fecha inexistente', { message: 'hola', localDate: '2026-02-30' }],
    ['sin fecha', { message: 'hola' }],
  ])('rechaza %s', (_caso, body) => {
    expect(pingRequestSchema.safeParse(body).success).toBe(false);
  });

  it('valida la respuesta', () => {
    const body = { ok: true, echo: 'hola', localDate: '2026-11-29', runtime: 'deno 2.1.4' };
    expect(pingResponseSchema.safeParse(body).success).toBe(true);
    expect(pingResponseSchema.safeParse({ ...body, ok: false }).success).toBe(false);
  });

  it('valida la forma de error estable', () => {
    const body = { error: { code: 'validation', message: 'Petición no válida' } };
    expect(apiErrorSchema.safeParse(body).success).toBe(true);
    expect(apiErrorSchema.safeParse({ error: { code: '', message: '' } }).success).toBe(false);
  });
});
