// Prueba de `index.ts` con Deno de verdad (T9.6, como la de `purge-orphans`, ADR 0081): `deno test`, en el job `edge-check` del CI. La lógica
// (`handler.ts`) se prueba en Jest; aquí solo lo que Jest no ve: con qué clave y con qué sesión se llama a cada función de la base y a Storage.
//
// Arranca la función en su propio proceso, como en producción, contra un servidor falso que hace de PostgREST y de Storage. Solo puede conectarse a
// esta máquina (`--allow-net`). Los datos de la base falsa llevan los tipos generados: cambiar una función sin cambiar esto no compila.
import assert from 'node:assert/strict';

import type { Database } from '../../../src/core/supabase/database.types.ts';

type Rpc = Database['public']['Functions'];

// `Deno.serve` sin opciones, como lo llama `index.ts`.
const FUNCTION_URL = 'http://127.0.0.1:8000';
const TOKEN = 'sesion-de-prueba';
const PUBLIC_KEY = 'clave-publica';
const SECRET_KEY = 'clave-secreta';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001';
const EXPORT = 'bbbbbbbb-0000-4000-8000-000000000001';
const PHOTO = 'cccccccc-0000-4000-8000-000000000001';
const PHOTO_PATH = `${USER}/${PHOTO}.jpg`;
const EXPIRES = '2026-12-28T10:00:00+00:00';

const REQUEST = 'POST /rest/v1/rpc/request_data_export';
const DATA = 'POST /rest/v1/rpc/export_my_data';
const PHOTOS = 'POST /rest/v1/rpc/data_export_photos';
const ADVANCE = 'POST /rest/v1/rpc/advance_data_export';
const READY = 'GET /rest/v1/data_exports';
const DOWNLOAD = `GET /storage/v1/object/progress-photos/${PHOTO_PATH}`;
const UPLOAD = (suffix: string) => `POST /storage/v1/object/exports/${USER}/${EXPORT}${suffix}.zip`;
const SIGN = `POST /storage/v1/object/sign/exports/${USER}/${EXPORT}-2.zip`;

interface Call {
  route: string;
  query: URLSearchParams;
  headers: Headers;
  text: string;
}

type Replies = Record<string, () => Response>;

const requested = (files: number): Replies => ({
  [REQUEST]: () =>
    Response.json({ id: EXPORT, user_id: USER, files, expires_at: null } satisfies Record<
      keyof Rpc['request_data_export']['Returns'][number],
      unknown
    >),
});

interface Run {
  status: number;
  body: unknown;
  calls: Call[];
  logs: string;
}

/** La función contesta (405 a un GET, sin hacer nada) cuando ya está en marcha. */
async function ready(): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(FUNCTION_URL);
      await response.body?.cancel();
      assert.equal(response.status, 405);
      return;
    } catch (error) {
      if (error instanceof assert.AssertionError) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error('la función no ha arrancado');
}

/** Arranca la función, le manda UNA petición como la de la app y la para. */
async function callOnce(
  request: unknown,
  answers: Replies,
  env: Record<string, string> = {
    // En producción las claves llegan juntas, por nombre: manda la `default` y no la suelta.
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: PUBLIC_KEY }),
    SUPABASE_SECRET_KEYS: JSON.stringify({ otra: 'no-es-esta', default: SECRET_KEY }),
    SUPABASE_SECRET_KEY: 'tampoco-esta',
  },
): Promise<Run> {
  const calls: Call[] = [];
  const fake = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
    const url = new URL(req.url);
    const route = `${req.method} ${url.pathname}`;
    const text = new TextDecoder('latin1').decode(await req.arrayBuffer());
    calls.push({ route, query: url.searchParams, headers: req.headers, text });
    return answers[route]?.() ?? new Response(null, { status: 404 });
  });
  // Solo las variables de la prueba y las que Deno necesita para encontrar su caché: nada del equipo se cuela en la función.
  const system = Object.fromEntries(
    ['PATH', 'HOME', 'DENO_DIR'].flatMap((name) => {
      const value = Deno.env.get(name);
      return value === undefined ? [] : [[name, value]];
    }),
  );
  const child = new Deno.Command(Deno.execPath(), {
    args: [
      'run',
      '--no-prompt',
      '--no-lock',
      `--config=${new URL('deno.json', import.meta.url).pathname}`,
      '--allow-env',
      '--allow-read',
      '--allow-net=127.0.0.1,0.0.0.0:8000',
      new URL('index.ts', import.meta.url).href,
    ],
    clearEnv: true,
    env: { ...system, SUPABASE_URL: `http://127.0.0.1:${fake.addr.port}`, ...env },
    stdout: 'piped',
    stderr: 'piped',
  }).spawn();
  let status = 0;
  let body: unknown;
  let logs = '';
  try {
    await ready();
    const response = await fetch(FUNCTION_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(request),
    });
    status = response.status;
    body = await response.json();
  } finally {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ya había terminado (no arrancó): lo que importa es lo que dejó escrito.
    }
    const output = await child.output();
    await fake.shutdown();
    const text = new TextDecoder();
    logs = text.decode(output.stdout) + text.decode(output.stderr);
    if (status === 0) {
      console.error(logs); // No ha llegado a contestar: sin esto no se sabría por qué.
    }
  }
  return { status, body, calls, logs };
}

/** Lo que decide qué puede ver cada quien va con la sesión de la persona; lo demás, con la clave secreta. */
function assertKeys({ calls }: Run, asPerson: string[]): void {
  for (const { route, headers } of calls) {
    const person = asPerson.includes(route);
    assert.equal(headers.get('apikey'), person ? PUBLIC_KEY : SECRET_KEY, route);
    assert.equal(headers.get('authorization') === `Bearer ${TOKEN}`, person, route);
  }
}

const routes = (run: Run) => run.calls.map((call) => call.route);

Deno.test('los datos: los lee como la persona, los sube y anota el archivo', async () => {
  const run = await callOnce(
    { action: 'prepare' },
    {
      ...requested(0),
      [DATA]: () =>
        Response.json({
          version: 1,
          generated_at: '2026-12-27T10:00:00+00:00',
          account: {},
          tables: { profiles: [{ full_name: 'Persona' }] },
        }),
      [UPLOAD('')]: () => Response.json({ Id: '1', Key: 'x' }),
      [ADVANCE]: () => Response.json({ files: 1, expires_at: null }),
    },
  );

  assert.equal(run.status, 200, run.logs);
  assert.deepEqual(run.body, { files: 1, expiresAt: null });
  assert.deepEqual(routes(run), [REQUEST, DATA, UPLOAD(''), ADVANCE]);
  assertKeys(run, [REQUEST, DATA]);
  const upload = run.calls[2];
  assert.equal(upload?.headers.get('content-type'), 'application/zip');
  assert.equal(upload?.headers.get('x-upsert'), 'true');
  assert.ok(upload?.text.startsWith('PK\x03\x04'));
  assert.ok(upload?.text.includes('csv/perfil.csv'));
  assert.deepEqual(JSON.parse(run.calls[3]?.text ?? ''), {
    p_export_id: EXPORT,
    p_files: 0,
    p_last_photo_id: null,
    p_uploaded: true,
  });
});

Deno.test('las fotos: solo baja las que dice la base', async () => {
  const run = await callOnce(
    { action: 'prepare' },
    {
      ...requested(1),
      [PHOTOS]: () =>
        Response.json([
          {
            photo_id: PHOTO,
            storage_path: PHOTO_PATH,
            local_date: '2026-12-01',
            pose: 'front',
            stored: true,
          },
        ] satisfies Rpc['data_export_photos']['Returns']),
      [DOWNLOAD]: () => new Response('esto es un JPEG'),
      [UPLOAD('-2')]: () => Response.json({ Id: '1', Key: 'x' }),
      [ADVANCE]: () => Response.json({ files: 2, expires_at: EXPIRES }),
    },
  );

  assert.equal(run.status, 200, run.logs);
  assert.deepEqual(run.body, { files: 2, expiresAt: EXPIRES });
  assert.deepEqual(routes(run), [REQUEST, PHOTOS, DOWNLOAD, UPLOAD('-2'), ADVANCE]);
  assertKeys(run, [REQUEST, PHOTOS]);
  assert.deepEqual(JSON.parse(run.calls[1]?.text ?? ''), {
    p_export_id: EXPORT,
  } satisfies Rpc['data_export_photos']['Args']);
  assert.ok(run.calls[3]?.text.includes('esto es un JPEG'));
  assert.equal(JSON.parse(run.calls[4]?.text ?? '').p_last_photo_id, PHOTO);
});

Deno.test('la descarga: solo de una copia propia que no ha caducado', async () => {
  const run = await callOnce(
    { action: 'download', file: 2 },
    {
      [READY]: () =>
        Response.json([
          { id: EXPORT, user_id: USER, files: 2, ready_at: '2026-12-27T10:00:00+00:00' },
        ]),
      [SIGN]: () => Response.json({ signedURL: '/object/sign/exports/x.zip?token=firmado' }),
    },
  );

  assert.equal(run.status, 200, run.logs);
  assert.deepEqual(routes(run), [READY, SIGN]);
  assertKeys(run, [READY]);
  const { url } = run.body as { url: string };
  assert.ok(url.includes('/storage/v1/object/sign/exports/x.zip?token=firmado'), url);
  assert.ok(url.includes('download=evocoach-fotos-1-2026-12-27.zip'), url);
  const now = Date.parse(run.calls[0]?.query.get('expires_at')?.replace('gt.', '') ?? '');
  assert.ok(Math.abs(Date.now() - now) < 60_000);
  assert.equal(JSON.parse(run.calls[1]?.text ?? '').expiresIn, 300);
});

Deno.test('un fallo sale con su código y no deja de quién era', async () => {
  const cases: [Replies, number, string][] = [
    [
      {
        [REQUEST]: () => Response.json({ code: '42501', message: 'forbidden' }, { status: 403 }),
      },
      403,
      'forbidden',
    ],
    [
      {
        [REQUEST]: () =>
          Response.json({ code: 'PGRST303', message: 'JWT expired' }, { status: 401 }),
      },
      401,
      'auth',
    ],
    [
      {
        ...requested(1),
        [PHOTOS]: () =>
          Response.json([
            {
              photo_id: PHOTO,
              storage_path: PHOTO_PATH,
              local_date: '2026-12-01',
              pose: 'front',
              stored: true,
            },
          ]),
        [DOWNLOAD]: () => Response.json({ message: PHOTO_PATH }, { status: 500 }),
      },
      500,
      'server',
    ],
  ];
  for (const [answers, status, code] of cases) {
    const run = await callOnce({ action: 'prepare' }, answers);
    assert.equal(run.status, status, code);
    assert.equal((run.body as { error: { code: string } }).error.code, code);
    assert.ok(run.logs.includes(`{"event":"export_my_data.prepare_failed","code":"${code}"}`));
    for (const secret of [USER, PHOTO, TOKEN, SECRET_KEY]) {
      assert.ok(!run.logs.includes(secret), secret);
    }
    assert.ok(!routes(run).includes(ADVANCE));
  }
});

Deno.test('sin las claves de la plataforma no llama a nada', async () => {
  const run = await callOnce({ action: 'prepare' }, requested(0), {
    SUPABASE_SECRET_KEY: SECRET_KEY,
  });
  assert.equal(run.status, 500);
  assert.deepEqual(run.calls, []);
});
