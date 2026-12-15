import {
  PHOTO_LIST_LIMIT,
  PHOTO_URL_REFRESH_MARGIN_SECONDS,
  PHOTO_URL_STALE_MS,
  PHOTO_URL_TTL_SECONDS,
  comparisonCandidates,
  countByPose,
  defaultCompanion,
  filterByPose,
  isUrlUsable,
  orderForComparison,
  sortPhotos,
  type ProgressPhoto,
} from '../photo-gallery';
import type { PhotoPose } from '../photo-rules';

const CLIENT = '01990000-0000-7000-8000-00000000000a';

function photo(id: string, localDate: string, pose: PhotoPose = 'front'): ProgressPhoto {
  return {
    id,
    localDate,
    pose,
    storagePath: `${CLIENT}/${id}.jpg`,
    width: 1200,
    height: 1600,
    sizeBytes: 400_000,
  };
}

const A = photo('01990000-0000-7000-8000-000000000001', '2026-10-01', 'front');
const B = photo('01990000-0000-7000-8000-000000000002', '2026-11-01', 'front');
const C = photo('01990000-0000-7000-8000-000000000003', '2026-12-01', 'front');
const SIDE = photo('01990000-0000-7000-8000-000000000004', '2026-11-15', 'side');

describe('las constantes', () => {
  it('el tope de la lista es de 200', () => {
    expect(PHOTO_LIST_LIMIT).toBe(200);
  });

  it('la URL firmada vive 10 minutos y se deja de usar un minuto antes de caducar', () => {
    expect(PHOTO_URL_TTL_SECONDS).toBe(600);
    expect(PHOTO_URL_REFRESH_MARGIN_SECONDS).toBe(60);
    expect(PHOTO_URL_STALE_MS).toBe(540_000);
  });
});

describe('sortPhotos', () => {
  it('pone la más reciente primero', () => {
    expect(sortPhotos([A, C, B]).map((p) => p.id)).toEqual([C.id, B.id, A.id]);
  });

  it('con el mismo día manda el id más nuevo (UUIDv7: se hizo después)', () => {
    const early = photo('01990000-0000-7000-8000-0000000000a1', '2026-12-01', 'front');
    const late = photo('01990000-0000-7000-8000-0000000000a2', '2026-12-01', 'side');
    expect(sortPhotos([early, late]).map((p) => p.id)).toEqual([late.id, early.id]);
    expect(sortPhotos([late, early]).map((p) => p.id)).toEqual([late.id, early.id]);
  });

  it('no modifica la lista que recibe y la lista vacía da otra vacía', () => {
    const input = [A, C, B];
    const sorted = sortPhotos(input);
    expect(input.map((p) => p.id)).toEqual([A.id, C.id, B.id]);
    expect(sorted).not.toBe(input);
    expect(sortPhotos([])).toEqual([]);
  });
});

describe('filterByPose', () => {
  const ALL = [A, B, C, SIDE];

  it('«all» deja todas', () => {
    expect(filterByPose(ALL, 'all')).toEqual(ALL);
  });

  it('«all» da una lista nueva: quien la ordene o la recorte no toca la de la consulta', () => {
    const result = filterByPose(ALL, 'all');

    expect(result).not.toBe(ALL);
    result.pop();
    expect(ALL).toHaveLength(4);
  });

  it('una postura deja solo las suyas, en el mismo orden', () => {
    expect(filterByPose(ALL, 'front').map((p) => p.id)).toEqual([A.id, B.id, C.id]);
    expect(filterByPose(ALL, 'side').map((p) => p.id)).toEqual([SIDE.id]);
    expect(filterByPose(ALL, 'back')).toEqual([]);
  });
});

describe('countByPose', () => {
  it('cuenta las de cada postura y da 0 a las que no hay', () => {
    expect(countByPose([A, B, C, SIDE])).toEqual({ front: 3, side: 1, back: 0 });
    expect(countByPose([])).toEqual({ front: 0, side: 0, back: 0 });
  });
});

describe('comparisonCandidates', () => {
  it('son las otras fotos de la MISMA postura, la más reciente primero', () => {
    expect(comparisonCandidates(B, [A, B, C, SIDE]).map((p) => p.id)).toEqual([C.id, A.id]);
  });

  it('no incluye la propia foto ni las de otra postura', () => {
    const result = comparisonCandidates(SIDE, [A, B, C, SIDE]);
    expect(result).toEqual([]);
  });

  it('con una sola foto de esa postura no hay con qué comparar', () => {
    expect(comparisonCandidates(A, [A])).toEqual([]);
  });
});

describe('defaultCompanion', () => {
  it('una foto reciente se compara con la más antigua (el punto de partida)', () => {
    expect(defaultCompanion(C, [B, A])?.id).toBe(A.id);
    expect(defaultCompanion(B, [C, A])?.id).toBe(A.id);
  });

  it('la más antigua se compara con la más reciente', () => {
    expect(defaultCompanion(A, [C, B])?.id).toBe(C.id);
  });

  it('con un solo candidato, ese', () => {
    expect(defaultCompanion(A, [B])?.id).toBe(B.id);
    expect(defaultCompanion(C, [B])?.id).toBe(B.id);
  });

  it('el mismo día decide el id: la hecha después cuenta como más reciente', () => {
    const first = photo('01990000-0000-7000-8000-0000000000b1', '2026-12-01');
    const second = photo('01990000-0000-7000-8000-0000000000b2', '2026-12-01');
    expect(defaultCompanion(second, [first])?.id).toBe(first.id);
    expect(defaultCompanion(first, [second])?.id).toBe(second.id);
  });

  it('sin candidatos no hay pareja', () => {
    expect(defaultCompanion(A, [])).toBeNull();
  });
});

describe('orderForComparison', () => {
  it('«antes» es la de un día anterior y «después» la posterior, la reciba como la reciba', () => {
    expect(orderForComparison(C, A)).toEqual({ before: A, after: C });
    expect(orderForComparison(A, C)).toEqual({ before: A, after: C });
  });

  it('el mismo día decide el id', () => {
    const first = photo('01990000-0000-7000-8000-0000000000b1', '2026-12-01');
    const second = photo('01990000-0000-7000-8000-0000000000b2', '2026-12-01');
    expect(orderForComparison(second, first)).toEqual({ before: first, after: second });
  });
});

describe('isUrlUsable', () => {
  const T0 = 1_000_000;
  const USABLE_MS = 540_000;

  it('vale recién firmada y hasta que quede el margen', () => {
    expect(isUrlUsable(T0, T0)).toBe(true);
    expect(isUrlUsable(T0, T0 + USABLE_MS - 1)).toBe(true);
  });

  it('deja de valer cuando falta el margen para que caduque', () => {
    expect(isUrlUsable(T0, T0 + USABLE_MS)).toBe(false);
    expect(isUrlUsable(T0, T0 + PHOTO_URL_TTL_SECONDS * 1000)).toBe(false);
  });

  it('una URL «del futuro» (el reloj retrocedió) o sin hora de lectura no se fía', () => {
    expect(isUrlUsable(T0 + 1, T0)).toBe(false);
    expect(isUrlUsable(0, T0)).toBe(false);
  });

  it('una consulta sin datos (hora de lectura 0) nunca vale, vaya el reloj por donde vaya', () => {
    // Con un reloj pequeño `now - 0` cabría en la vigencia: la hora 0 («nunca se leyó») se descarta aparte.
    expect(isUrlUsable(0, 1_000)).toBe(false);
    expect(isUrlUsable(-1, 1_000)).toBe(false);
  });
});
