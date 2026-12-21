import { EXPO_PUSH_TOKEN_PATTERN, isExpoPushToken } from '../push-token';

describe('isExpoPushToken', () => {
  it.each([
    'ExponentPushToken[abcdefghijklmnop]',
    'ExpoPushToken[abcdefghijklmnop]',
    'ExponentPushToken[abcdefghij]',
    `ExponentPushToken[${'b'.repeat(100)}]`,
    'ExpoPushToken[abc_def-ghijkl]',
    'ExponentPushToken[ABCdef0123456789_-]',
  ])('acepta %s', (token) => {
    expect(isExpoPushToken(token)).toBe(true);
  });

  it.each([
    ['vacío', ''],
    ['sin forma', 'abc'],
    ['otro prefijo', 'FooToken[abcdefghijklmnop]'],
    ['con algo delante', 'xExponentPushToken[abcdefghijklmnop]'],
    ['con algo detrás', 'ExponentPushToken[abcdefghijklmnop]x'],
    ['nueve dentro (mínimo diez)', 'ExponentPushToken[abcdefghi]'],
    ['ciento uno dentro (máximo cien)', `ExponentPushToken[${'a'.repeat(101)}]`],
    ['corchetes vacíos', 'ExponentPushToken[]'],
    ['sin corchete de cierre', 'ExponentPushToken[abcdefghijklmnop'],
    ['con un carácter fuera del conjunto', 'ExponentPushToken[abcdefghij!klm]'],
    ['con un espacio', 'ExponentPushToken[abcdefghij klm]'],
    ['con un salto de línea', 'ExponentPushToken[abcdefghijklmnop]\n'],
    ['en minúsculas', 'exponentpushtoken[abcdefghijklmnop]'],
  ])('rechaza %s', (_name, token) => {
    expect(isExpoPushToken(token)).toBe(false);
  });

  it.each([null, undefined, 7, {}, ['ExponentPushToken[abcdefghijklmnop]']])(
    'rechaza lo que no es texto (%p)',
    (value) => {
      expect(isExpoPushToken(value)).toBe(false);
    },
  );

  it('el patrón es el de la restricción push_tokens_expo_token_format de la base', () => {
    expect(EXPO_PUSH_TOKEN_PATTERN.source).toBe(
      '^(ExponentPushToken|ExpoPushToken)\\[[A-Za-z0-9_-]{10,100}\\]$',
    );
  });
});
