import { parseInvitationLinkCode } from '../invitation-link';

describe('parseInvitationLinkCode', () => {
  it('devuelve el código de un enlace bien formado', () => {
    expect(parseInvitationLinkCode('7K3M9Q2X')).toBe('7K3M9Q2X');
  });

  it('lo normaliza como el campo de la pantalla: mayúsculas, sin guion ni espacios', () => {
    expect(parseInvitationLinkCode('7k3m-9q2x')).toBe('7K3M9Q2X');
    expect(parseInvitationLinkCode(' 7K3M 9Q2X ')).toBe('7K3M9Q2X');
  });

  it('lee las letras ambiguas como Crockford (I y L son 1, O es 0)', () => {
    expect(parseInvitationLinkCode('ABCD-2O4I')).toBe('ABCD2041');
    expect(parseInvitationLinkCode('LLLLLLLL')).toBe('11111111');
  });

  it.each([
    ['más corto', '7K3M9Q2'],
    ['más largo', '7K3M9Q2XA'],
    ['vacío', ''],
    ['solo separadores', ' - '],
    ['con la U, que Crockford no usa', '7K3M9Q2U'],
    ['con símbolos', '7K3M9Q2!'],
    ['con una ruta dentro', '../admin'],
  ])('rechaza un código %s', (_name, value) => {
    expect(parseInvitationLinkCode(value)).toBeNull();
  });

  it.each([
    ['sin parámetro', undefined],
    ['nulo', null],
    ['un número', 78392872],
    ['una lista (parámetro repetido)', ['7K3M9Q2X', '7K3M9Q2X']],
    ['un objeto', { code: '7K3M9Q2X' }],
  ])('rechaza lo que no es un texto: %s', (_name, value) => {
    expect(parseInvitationLinkCode(value)).toBeNull();
  });
});
