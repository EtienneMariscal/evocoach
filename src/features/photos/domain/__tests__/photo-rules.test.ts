import {
  isWithinPhotoBudget,
  PHOTO_BUCKET,
  PHOTO_CONTENT_TYPE,
  PHOTO_JPEG_QUALITIES,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_EDGE_PX,
  PHOTO_POSES,
  photoKilobytes,
  photoStoragePath,
  uploadPercent,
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

describe('guardar la foto en la cuenta', () => {
  it('las posturas son las tres del enum de la base de datos, en el orden en que se enseñan', () => {
    expect(PHOTO_POSES).toEqual(['front', 'side', 'back']);
  });

  it('el bucket y el tipo son los que admite Storage (migración 013)', () => {
    expect(PHOTO_BUCKET).toBe('progress-photos');
    expect(PHOTO_CONTENT_TYPE).toBe('image/jpeg');
  });

  it('la ruta del archivo es `{cliente}/{foto}.jpg`, la que exige la base de datos', () => {
    const client = '01990000-0000-7000-8000-00000000000a';
    const photo = '01990000-0000-7000-8000-00000000000b';

    expect(photoStoragePath(client, photo)).toBe(`${client}/${photo}.jpg`);
  });
});

describe('uploadPercent', () => {
  it('es el porcentaje entero de lo enviado', () => {
    expect(uploadPercent(0, 1000)).toBe(0);
    expect(uploadPercent(250, 1000)).toBe(25);
    expect(uploadPercent(500, 1000)).toBe(50);
    expect(uploadPercent(1000, 1000)).toBe(100);
  });

  it('redondea hacia abajo: el 100 solo sale con todo enviado', () => {
    expect(uploadPercent(999, 1000)).toBe(99);
    expect(uploadPercent(997, 1000)).toBe(99);
    expect(uploadPercent(1, 1000)).toBe(0);
  });

  it('no se sale de 0 a 100 aunque lo enviado pase del total (el protocolo añade bytes)', () => {
    expect(uploadPercent(1200, 1000)).toBe(100);
  });

  it('sin total conocido o sin nada enviado es 0, también con valores que no son números', () => {
    expect(uploadPercent(500, 0)).toBe(0);
    expect(uploadPercent(500, -1)).toBe(0);
    expect(uploadPercent(-5, 1000)).toBe(0);
    expect(uploadPercent(Number.NaN, 1000)).toBe(0);
    expect(uploadPercent(500, Number.NaN)).toBe(0);
  });
});
