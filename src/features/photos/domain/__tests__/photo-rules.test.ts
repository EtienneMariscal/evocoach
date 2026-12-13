import {
  isWithinPhotoBudget,
  PHOTO_JPEG_QUALITIES,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE_PX,
  photoKilobytes,
} from '../photo-rules';

describe('topes de la foto de progreso', () => {
  it('son los del plan: lado mayor de 1600 px y 600 KB', () => {
    expect(PHOTO_MAX_EDGE_PX).toBe(1600);
    expect(PHOTO_MAX_BYTES).toBe(600_000);
  });

  it('las calidades van de la mejor a la peor, dentro de lo que admite el JPEG, y no se repiten', () => {
    expect(PHOTO_JPEG_QUALITIES.length).toBeGreaterThan(1);
    for (const quality of PHOTO_JPEG_QUALITIES) {
      expect(quality).toBeGreaterThan(0);
      expect(quality).toBeLessThanOrEqual(1);
    }
    expect([...PHOTO_JPEG_QUALITIES]).toEqual([...PHOTO_JPEG_QUALITIES].sort((a, b) => b - a));
    expect(new Set(PHOTO_JPEG_QUALITIES).size).toBe(PHOTO_JPEG_QUALITIES.length);
  });
});

describe('isWithinPhotoBudget', () => {
  it('admite lo que pesa hasta el tope, tope incluido', () => {
    expect(isWithinPhotoBudget(1)).toBe(true);
    expect(isWithinPhotoBudget(412_345)).toBe(true);
    expect(isWithinPhotoBudget(PHOTO_MAX_BYTES)).toBe(true);
  });

  it('rechaza lo que pasa del tope por un solo byte', () => {
    expect(isWithinPhotoBudget(PHOTO_MAX_BYTES + 1)).toBe(false);
  });

  it('rechaza un peso que no se midió bien: cero, negativo, NaN o infinito', () => {
    expect(isWithinPhotoBudget(0)).toBe(false);
    expect(isWithinPhotoBudget(-5)).toBe(false);
    expect(isWithinPhotoBudget(Number.NaN)).toBe(false);
    expect(isWithinPhotoBudget(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('photoKilobytes', () => {
  it('redondea hacia arriba, en kilobytes de 1000 bytes', () => {
    expect(photoKilobytes(412_000)).toBe(412);
    expect(photoKilobytes(412_001)).toBe(413);
    expect(photoKilobytes(599_999)).toBe(600);
  });

  it('nunca dice 0 de algo que pesa', () => {
    expect(photoKilobytes(1)).toBe(1);
    expect(photoKilobytes(0)).toBe(1);
  });
});
