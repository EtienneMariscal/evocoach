import {
  OTP_MAX_LENGTH,
  OTP_MIN_LENGTH,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  VALIDATION_CODES,
  emailOnlySchema,
  isValidEmail,
  isValidationCode,
  loginSchema,
  normalizeEmail,
  registerSchema,
  resetPasswordSchema,
  utf8ByteLength,
  verifyCodeSchema,
} from '../credentials';

/** El código de validación del primer error de un esquema (los mensajes del dominio son códigos). */
function firstIssue(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? null : (result.error?.issues[0]?.message ?? null);
}

const LONG_ENOUGH = 'x'.repeat(PASSWORD_MIN_LENGTH);

describe('correo', () => {
  it('acepta un correo normal, también con espacios alrededor', () => {
    expect(emailOnlySchema.safeParse({ email: 'ana@example.com' }).success).toBe(true);
    expect(emailOnlySchema.safeParse({ email: '  ana@example.com  ' }).success).toBe(true);
  });

  it.each(['', 'ana', 'ana@', '@example.com', 'ana@@example.com', 'ana example@x.com'])(
    'rechaza «%s» con el código emailInvalid',
    (email) => {
      expect(firstIssue(emailOnlySchema.safeParse({ email }))).toBe('emailInvalid');
    },
  );

  it('normalizeEmail recorta y pasa a minúsculas', () => {
    expect(normalizeEmail('  Ana@Example.COM ')).toBe('ana@example.com');
  });

  it('isValidEmail vale para parámetros de ruta de cualquier tipo', () => {
    expect(isValidEmail('ana@example.com')).toBe(true);
    expect(isValidEmail('no es un correo')).toBe(false);
    expect(isValidEmail(undefined)).toBe(false);
    expect(isValidEmail(['ana@example.com'])).toBe(false);
  });
});

describe('contraseña', () => {
  it('el alta exige la longitud mínima del servidor', () => {
    const short = 'x'.repeat(PASSWORD_MIN_LENGTH - 1);

    expect(registerSchema.safeParse({ email: 'a@b.es', password: LONG_ENOUGH }).success).toBe(true);
    expect(firstIssue(registerSchema.safeParse({ email: 'a@b.es', password: short }))).toBe(
      'passwordTooShort',
    );
  });

  it('el alta rechaza más de 72 bytes (el límite de bcrypt)', () => {
    const tooLong = 'x'.repeat(PASSWORD_MAX_BYTES + 1);

    expect(registerSchema.safeParse({ email: 'a@b.es', password: 'x'.repeat(72) }).success).toBe(
      true,
    );
    expect(firstIssue(registerSchema.safeParse({ email: 'a@b.es', password: tooLong }))).toBe(
      'passwordTooLong',
    );
  });

  it('los límites se cuentan en bytes: 40 «ñ» son 40 caracteres pero 80 bytes y el servidor las rechaza', () => {
    // Comprobado contra Supabase local: 36 «ñ» (72 bytes) se aceptan y 40 «ñ» (80 bytes) dan `validation_failed`.
    expect(registerSchema.safeParse({ email: 'a@b.es', password: 'ñ'.repeat(36) }).success).toBe(
      true,
    );
    expect(
      firstIssue(registerSchema.safeParse({ email: 'a@b.es', password: 'ñ'.repeat(40) })),
    ).toBe('passwordTooLong');
  });

  it('utf8ByteLength cuenta 1, 2, 3 y 4 bytes según el carácter, también los emojis', () => {
    expect(utf8ByteLength('a')).toBe(1);
    expect(utf8ByteLength('ñ')).toBe(2);
    expect(utf8ByteLength('€')).toBe(3);
    expect(utf8ByteLength('🔑')).toBe(4);
    expect(utf8ByteLength('')).toBe(0);
    expect(utf8ByteLength('añ€🔑')).toBe(1 + 2 + 3 + 4);
  });

  it('al entrar solo se exige que no esté vacía (la regla de longitud no se aplica a cuentas antiguas)', () => {
    expect(loginSchema.safeParse({ email: 'a@b.es', password: 'corta' }).success).toBe(true);
    expect(firstIssue(loginSchema.safeParse({ email: 'a@b.es', password: '' }))).toBe(
      'passwordRequired',
    );
  });

  it('no recorta los espacios de una contraseña', () => {
    const parsed = registerSchema.parse({ email: 'a@b.es', password: `  ${LONG_ENOUGH}  ` });

    expect(parsed.password).toBe(`  ${LONG_ENOUGH}  `);
  });
});

describe('código', () => {
  // La longitud la fija el servidor (6 en local, 8 por defecto en Supabase alojado, ADR 0046): el cliente acepta el
  // rango que admite Supabase y no la adivina.
  it(`son entre ${OTP_MIN_LENGTH} y ${OTP_MAX_LENGTH} dígitos`, () => {
    expect(OTP_MIN_LENGTH).toBe(6);
    expect(OTP_MAX_LENGTH).toBe(10);
  });

  it.each(['123456', '12345678', '1234567890'])('acepta el código «%s»', (code) => {
    expect(verifyCodeSchema.safeParse({ code }).success).toBe(true);
  });

  it('acepta el código con espacios alrededor y lo recorta', () => {
    expect(verifyCodeSchema.parse({ code: ' 12345678 ' })).toEqual({ code: '12345678' });
  });

  it.each(['', '12345', '12345678901', 'abcdef', 'abcdefgh', '12 456', '12345a', '1234 5678'])(
    'rechaza «%s» con el código codeInvalid',
    (code) => {
      expect(firstIssue(verifyCodeSchema.safeParse({ code }))).toBe('codeInvalid');
    },
  );

  it('recuperar la contraseña pide el código y la contraseña nueva', () => {
    expect(resetPasswordSchema.safeParse({ code: '123456', password: LONG_ENOUGH }).success).toBe(
      true,
    );
    expect(resetPasswordSchema.safeParse({ code: '12345678', password: LONG_ENOUGH }).success).toBe(
      true,
    );
    expect(resetPasswordSchema.safeParse({ code: '12', password: LONG_ENOUGH }).success).toBe(
      false,
    );
    expect(resetPasswordSchema.safeParse({ code: '123456', password: 'corta' }).success).toBe(
      false,
    );
  });
});

describe('códigos de validación', () => {
  it('reconoce los suyos y nada más', () => {
    for (const code of VALIDATION_CODES) {
      expect(isValidationCode(code)).toBe(true);
    }
    expect(isValidationCode('Invalid email address')).toBe(false);
    expect(isValidationCode(undefined)).toBe(false);
  });
});
