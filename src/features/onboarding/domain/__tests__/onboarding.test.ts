import {
  EMPTY_DRAFT,
  FULL_NAME_MAX_LENGTH,
  clientProfileSchema,
  hasInvisibleOrControl,
  invitationCodeSchema,
  isDraftComplete,
  isValidationCode,
  normalizeInvitationCode,
  professionalProfileSchema,
  type OnboardingDraft,
} from '../onboarding';

/** El código del primer mensaje de error del esquema (los esquemas devuelven CÓDIGOS, no textos). */
function firstIssue(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.error?.issues[0]?.message;
}

// Los caracteres invisibles se montan por código de carácter: escritos en el fuente se perderían o romperían la línea.
const withChar = (code: number) => `Ana${String.fromCodePoint(code)}Pérez`;

describe('hasInvisibleOrControl', () => {
  it.each([
    ['un salto de línea', 0x0a],
    ['un tabulador', 0x09],
    ['un carácter de control C1', 0x85],
    ['un espacio de anchura cero', 0x200b],
    ['una marca de dirección', 0x200e],
    ['un separador de línea', 0x2028],
    ['un control de dirección', 0x202e],
    ['un operador invisible', 0x2062],
    ['un aislamiento de dirección', 0x2066],
    ['una marca de orden de bytes', 0xfeff],
  ])('rechaza %s', (_caso, code) => {
    expect(hasInvisibleOrControl(withChar(code))).toBe(true);
  });

  it.each(['Ana Pérez', 'José María Núñez', 'Zoë', '李小龍', 'Ana 🙂'])('acepta «%s»', (valor) => {
    expect(hasInvisibleOrControl(valor)).toBe(false);
  });
});

describe('normalizeInvitationCode', () => {
  it('quita espacios y guiones y pasa a mayúsculas', () => {
    expect(normalizeInvitationCode(' abcd-2345 ')).toBe('ABCD2345');
  });

  it('lee I y L como 1, y O como 0 (lectura de Crockford)', () => {
    expect(normalizeInvitationCode('IlOo1234')).toBe('11001234');
  });

  it('es idempotente', () => {
    const once = normalizeInvitationCode('ab cd-ilo9');
    expect(normalizeInvitationCode(once)).toBe(once);
  });
});

describe('invitationCodeSchema', () => {
  it('acepta un código con el formato del servidor y lo devuelve normalizado', () => {
    const result = invitationCodeSchema.safeParse({ code: ' abcd-2345 ' });
    expect(result.success && result.data.code).toBe('ABCD2345');
  });

  it.each(['', 'ABC', 'ABCD23456', 'ABCD-234!', 'UUUUUUUU'])('rechaza «%s»', (code) => {
    const result = invitationCodeSchema.safeParse({ code });
    expect(result.success).toBe(false);
    expect(firstIssue(result)).toBe('codeInvalid');
  });
});

describe('clientProfileSchema / professionalProfileSchema', () => {
  it('recorta el nombre', () => {
    const result = clientProfileSchema.safeParse({ fullName: '  Ana Pérez  ' });
    expect(result.success && result.data.fullName).toBe('Ana Pérez');
  });

  it('un nombre vacío o de solo espacios pide el nombre', () => {
    expect(firstIssue(clientProfileSchema.safeParse({ fullName: '   ' }))).toBe('nameRequired');
  });

  it('rechaza caracteres invisibles o de control', () => {
    expect(firstIssue(clientProfileSchema.safeParse({ fullName: withChar(0x200b) }))).toBe(
      'nameInvalid',
    );
  });

  it('cuenta caracteres y no unidades UTF-16 para el máximo', () => {
    const emojis = '🙂'.repeat(FULL_NAME_MAX_LENGTH);
    expect(clientProfileSchema.safeParse({ fullName: emojis }).success).toBe(true);
    const result = clientProfileSchema.safeParse({ fullName: `${emojis}🙂` });
    expect(firstIssue(result)).toBe('nameTooLong');
  });

  it('el profesional necesita al menos una especialidad', () => {
    const result = professionalProfileSchema.safeParse({ fullName: 'Ana', specialties: [] });
    expect(firstIssue(result)).toBe('specialtiesRequired');
  });

  it('el profesional rechaza una especialidad desconocida', () => {
    const result = professionalProfileSchema.safeParse({ fullName: 'Ana', specialties: ['yoga'] });
    expect(result.success).toBe(false);
  });

  it('los mensajes de los esquemas son códigos de validación', () => {
    const results = [
      clientProfileSchema.safeParse({ fullName: '' }),
      clientProfileSchema.safeParse({ fullName: withChar(0x2028) }),
      professionalProfileSchema.safeParse({ fullName: 'x', specialties: [] }),
      invitationCodeSchema.safeParse({ code: 'x' }),
    ];
    for (const result of results) {
      expect(isValidationCode(firstIssue(result))).toBe(true);
    }
  });
});

describe('isValidationCode', () => {
  it('reconoce los códigos y descarta lo demás', () => {
    expect(isValidationCode('nameRequired')).toBe(true);
    expect(isValidationCode('Too small')).toBe(false);
    expect(isValidationCode(undefined)).toBe(false);
  });
});

describe('isDraftComplete', () => {
  const professional: OnboardingDraft = {
    ...EMPTY_DRAFT,
    role: 'professional',
    fullName: 'Ana',
    specialties: ['nutrition'],
  };
  const client: OnboardingDraft = {
    ...EMPTY_DRAFT,
    role: 'client',
    fullName: 'Luis',
    invitationCode: 'ABCD2345',
  };

  it('un borrador vacío no está completo', () => {
    expect(isDraftComplete(EMPTY_DRAFT)).toBe(false);
  });

  it('el profesional necesita nombre y especialidades', () => {
    expect(isDraftComplete(professional)).toBe(true);
    expect(isDraftComplete({ ...professional, specialties: [] })).toBe(false);
    expect(isDraftComplete({ ...professional, fullName: '' })).toBe(false);
  });

  it('el cliente necesita nombre y código', () => {
    expect(isDraftComplete(client)).toBe(true);
    expect(isDraftComplete({ ...client, invitationCode: null })).toBe(false);
    expect(isDraftComplete({ ...client, fullName: '' })).toBe(false);
  });

  it('sin rol no está completo aunque haya datos', () => {
    expect(isDraftComplete({ ...professional, role: null })).toBe(false);
  });
});
