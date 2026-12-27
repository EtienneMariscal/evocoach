// Lógica de la Edge Function `export-my-data` (T9.6, ADR 0091), SIN nada de Deno ni de Supabase: recibe sus dependencias, así que Jest la prueba entera.
import {
  EXPORT_URL_TTL_SECONDS,
  dataExportSchema,
  exportDownloadSchema,
  exportMyDataErrorSchema,
  exportMyDataRequestSchema,
  type DataExport,
  type ExportMyDataErrorCode,
} from '../../../shared/contracts/export-my-data.ts';
import { bearerToken } from '../_shared/session.ts';
import { accountFiles, photoName, type AccountData, type ExportedPhoto } from './files.ts';
import { zip } from './zip.ts';

/** Un fallo con su código. Lo que no sea esto es `server`. */
export class ExportFailure extends Error {
  readonly code: ExportMyDataErrorCode;

  constructor(code: ExportMyDataErrorCode) {
    super(code);
    this.code = code;
  }
}

/** Todas lanzan si algo falla. Las que reciben `accessToken` van con la sesión de quien pide: qué puede ver lo decide la base. */
export interface ExportMyDataDeps {
  /** La exportación vigente de esa persona, o una nueva. */
  requestExport(accessToken: string): Promise<DataExport & { id: string; userId: string }>;
  /** La que está lista para descargar, o `null`. */
  readyExport(
    accessToken: string,
  ): Promise<{ id: string; userId: string; files: number; readyAt: string } | null>;
  readData(accessToken: string): Promise<AccountData>;
  /** Las fotos que van en el siguiente archivo, en orden. */
  listPhotos(accessToken: string, exportId: string): Promise<ExportedPhoto[]>;
  downloadPhoto(path: string): Promise<Uint8Array>;
  /** Sube un .zip a `exports`. Si ya había uno en esa ruta (una llamada que se cortó), lo sustituye. */
  upload(path: string, data: Uint8Array): Promise<void>;
  /** Anota que hay un archivo más y hasta qué foto se ha llegado. */
  advance(
    exportId: string,
    step: { files: number; lastPhotoId: string | null; uploaded: boolean },
  ): Promise<DataExport>;
  sign(path: string, expiresInSeconds: number, downloadName: string): Promise<string>;
  now(): Date;
  /** Solo el código: nunca una ruta, una URL, la sesión ni un dato. */
  log(event: string, fields: { code: ExportMyDataErrorCode }): void;
}

const ERRORS: Record<ExportMyDataErrorCode, { status: number; message: string }> = {
  validation: { status: 400, message: 'Petición no válida' },
  auth: { status: 401, message: 'Sesión no válida' },
  forbidden: { status: 403, message: 'Sin acceso' },
  not_found: { status: 404, message: 'No hay ninguna copia lista' },
  rate_limited: { status: 429, message: 'Demasiadas peticiones' },
  server: { status: 500, message: 'Error interno' },
};

// Las fotos se piden a Storage de cuatro en cuatro.
const PARALLEL_DOWNLOADS = 4;

function reply(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    // La URL firmada es una credencial: que ningún intermediario la guarde.
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function fail(code: ExportMyDataErrorCode, status: number = ERRORS[code].status): Response {
  const { message } = ERRORS[code];
  return reply(exportMyDataErrorSchema.parse({ error: { code, message } }), status);
}

/** Dónde está un archivo de una exportación: el 1 se llama como ella y los demás llevan su número. */
function filePath({ userId, id }: { userId: string; id: string }, file: number): string {
  return `${userId}/${id}${file === 1 ? '' : `-${file}`}.zip`;
}

async function prepare(deps: ExportMyDataDeps, accessToken: string): Promise<DataExport> {
  const current = await deps.requestExport(accessToken);
  if (current.expiresAt !== null) {
    return current;
  }
  const { files } = current;
  const path = filePath(current, files + 1);
  if (files === 0) {
    const data = await deps.readData(accessToken);
    await deps.upload(path, zip(accountFiles(data), deps.now()));
    return deps.advance(current.id, { files, lastPhotoId: null, uploaded: true });
  }

  const photos = await deps.listPhotos(accessToken, current.id);
  const stored = photos.filter((photo) => photo.stored);
  const entries = [];
  for (let start = 0; start < stored.length; start += PARALLEL_DOWNLOADS) {
    const batch = stored.slice(start, start + PARALLEL_DOWNLOADS).map(async (photo) => ({
      name: photoName(photo),
      data: await deps.downloadPhoto(photo.path),
    }));
    entries.push(...(await Promise.all(batch)));
  }
  if (entries.length > 0) {
    await deps.upload(path, zip(entries, deps.now()));
  }
  return deps.advance(current.id, {
    files,
    lastPhotoId: photos.at(-1)?.id ?? null,
    uploaded: entries.length > 0,
  });
}

async function download(deps: ExportMyDataDeps, accessToken: string, file: number) {
  const ready = await deps.readyExport(accessToken);
  if (ready === null || file > ready.files) {
    throw new ExportFailure('not_found');
  }
  const name = file === 1 ? 'datos' : `fotos-${file - 1}`;
  return {
    url: await deps.sign(
      filePath(ready, file),
      EXPORT_URL_TTL_SECONDS,
      `evocoach-${name}-${ready.readyAt.slice(0, 10)}.zip`,
    ),
    expiresInSeconds: EXPORT_URL_TTL_SECONDS,
  };
}

export function createExportMyDataHandler(
  deps: ExportMyDataDeps,
): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== 'POST') {
      return fail('validation', 405);
    }
    const accessToken = bearerToken(req.headers.get('Authorization'));
    if (accessToken === null) {
      return fail('auth');
    }
    const request = exportMyDataRequestSchema.safeParse(await req.json().catch(() => null));
    if (!request.success) {
      return fail('validation');
    }
    try {
      return request.data.action === 'prepare'
        ? reply(dataExportSchema.parse(await prepare(deps, accessToken)), 200)
        : reply(
            exportDownloadSchema.parse(await download(deps, accessToken, request.data.file)),
            200,
          );
    } catch (error) {
      // Sin el error: puede llevar una ruta o una URL.
      const code = error instanceof ExportFailure ? error.code : 'server';
      deps.log(`export_my_data.${request.data.action}_failed`, { code });
      return fail(code);
    }
  };
}
