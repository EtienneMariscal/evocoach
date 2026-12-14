import { apiErrorSchema } from '@contracts/common';
import {
  PHOTO_ACCESS_ERROR_CODES,
  PHOTO_ACCESS_URL_TTL_SECONDS,
  photoAccessErrorCodeSchema,
  photoAccessErrorSchema,
  photoAccessRequestSchema,
  photoAccessResponseSchema,
} from '@contracts/photo-access';

import { ERROR_CATALOG } from '@/core/errors';

const PHOTO_ID = '0193f3c6-5b9e-7c3a-8d4e-1f2a3b4c5d6e';

describe('contrato photo-access', () => {
  it('la URL dura 60 segundos', () => {
    expect(PHOTO_ACCESS_URL_TTL_SECONDS).toBe(60);
  });

  describe('petición', () => {
    it('acepta el id de una foto (UUIDv7 incluido)', () => {
      expect(photoAccessRequestSchema.safeParse({ photoId: PHOTO_ID }).success).toBe(true);
      expect(
        photoAccessRequestSchema.safeParse({ photoId: '82000000-0000-4000-8000-000000000001' })
          .success,
      ).toBe(true);
    });

    it.each([
      ['sin id', {}],
      ['id vacío', { photoId: '' }],
      ['id que no es un UUID', { photoId: 'abc' }],
      ['id numérico', { photoId: 7 }],
      ['id nulo', { photoId: null }],
      ['un UUID con otra forma', { photoId: `${PHOTO_ID}/../x` }],
    ])('rechaza %s', (_caso, body) => {
      expect(photoAccessRequestSchema.safeParse(body).success).toBe(false);
    });

    it('descarta lo que sobra: una ruta mandada por quien llama no pasa al resultado', () => {
      const parsed = photoAccessRequestSchema.parse({
        photoId: PHOTO_ID,
        storagePath: 'otro-cliente/otra-foto.jpg',
        path: '../x',
      });
      expect(parsed).toEqual({ photoId: PHOTO_ID });
    });
  });

  describe('respuesta', () => {
    const body = {
      url: 'https://abc.supabase.co/storage/v1/object/sign/progress-photos/x/y.jpg?token=t',
      expiresInSeconds: 60,
    };

    it('acepta una URL y una vida positiva', () => {
      expect(photoAccessResponseSchema.safeParse(body).success).toBe(true);
    });

    it.each([
      ['sin URL', { expiresInSeconds: 60 }],
      ['URL que no es una URL', { ...body, url: 'no es una url' }],
      ['vida cero', { ...body, expiresInSeconds: 0 }],
      ['vida negativa', { ...body, expiresInSeconds: -1 }],
      ['vida con decimales', { ...body, expiresInSeconds: 59.5 }],
      ['sin vida', { url: body.url }],
    ])('rechaza %s', (_caso, value) => {
      expect(photoAccessResponseSchema.safeParse(value).success).toBe(false);
    });
  });

  describe('errores', () => {
    it('cada código de la función es un código del catálogo de errores de la app', () => {
      for (const code of PHOTO_ACCESS_ERROR_CODES) {
        expect(ERROR_CATALOG).toHaveProperty(code);
      }
    });

    it('son estos seis, en este orden', () => {
      expect([...PHOTO_ACCESS_ERROR_CODES]).toEqual([
        'validation',
        'auth',
        'forbidden',
        'not_found',
        'rate_limited',
        'server',
      ]);
    });

    it('la lista y el esquema dicen lo mismo', () => {
      expect([...photoAccessErrorCodeSchema.options]).toEqual([...PHOTO_ACCESS_ERROR_CODES]);
    });

    it('acepta la forma estable { error: { code, message } } con un código conocido', () => {
      const body = { error: { code: 'forbidden', message: 'Sin acceso' } };
      expect(photoAccessErrorSchema.safeParse(body).success).toBe(true);
      // y sigue siendo un error válido para la forma genérica de las Edge Functions
      expect(apiErrorSchema.safeParse(body).success).toBe(true);
    });

    it('rechaza un código que no es de la función', () => {
      expect(
        photoAccessErrorSchema.safeParse({ error: { code: 'method_not_allowed', message: 'x' } })
          .success,
      ).toBe(false);
      expect(photoAccessErrorSchema.safeParse({ error: { code: '', message: 'x' } }).success).toBe(
        false,
      );
    });
  });
});
