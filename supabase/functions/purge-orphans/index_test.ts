// Prueba de `index.ts` con Deno de verdad (T9.5, como la de `send-push`, ADR 0081): `deno test`, en el job `edge-check` del CI. La lógica
// (`handler.ts`) se prueba en Jest; aquí solo lo que Jest no ve: que las variables, la clave, la función de la base y Storage se llamen como
// toca y en su orden.
//
// Arranca la función en su propio proceso, como en producción, contra un servidor falso que hace de PostgREST y de Storage. Solo puede conectarse a
// esta máquina (`--allow-net`). Los datos de la base falsa llevan los tipos generados: cambiar su función sin cambiar esto no compila.
import assert from 'node:assert/strict';

import type { Database } from '../../../src/core/supabase/database.types.ts';

type Rpc = Database['public']['Functions'];

// `Deno.serve` sin opciones, como lo llama `index.ts`.
const FUNCTION_URL = 'http://127.0.0.1:8000';
const SECRET = 'secreto-de-prueba';
const DB_KEY = 'clave-de-la-base';

const PHOTO = 'aaaaaaaa-0000-4000-8000-000000000001/foto.jpg';
const EXPORT = 'aaaaaaaa-0000-4000-8000-000000000001/copia.zip';

const LIST = 'POST /rest/v1/rpc/orphan_storage_objects';
const REMOVE_PHOTO = 'DELETE /storage/v1/object/progress-photos';
const REMOVE_EXPORT = 'DELETE /storage/v1/object/exports';

const ORPHANS: Rpc['orphan_storage_objects']['Returns'] = [
  { bucket_id: 'progress-photos', name: PHOTO },
  { bucket_id: 'exports', name: EXPORT },
];

interface Call {
  route: string;
  headers: Headers;
  body: unknown;
}

type Replies = Record<string, () => Response>;

/** Todo va bien: dos archivos sin fila, que salen en la lista hasta que se borran. */
function replies(): Replies {
  const removed = new Set<string>();
  const remove = (name: string) => () => {
    removed.add(name);
    return Response.json([{ name }]);
  };
  return {
    [LIST]: () => Response.json(ORPHANS.filter(({ name }) => !removed.has(name))),
    [REMOVE_PHOTO]: remove(PHOTO),
    [REMOVE_EXPORT]: remove(EXPORT),
  };
}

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

/** Arranca la función con esas variables, le manda UNA petición como la del job y la para. */
async function callOnce(
  env: Record<string, string>,
  answers: Replies = replies(),
  secret: string = SECRET,
): Promise<Run> {
  const calls: Call[] = [];
  const fake = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
    const route = `${req.method} ${new URL(req.url).pathname}`;
    const text = await req.text();
    calls.push({ route, headers: req.headers, body: text === '' ? null : JSON.parse(text) });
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
      headers: { 'x-purge-orphans-secret': secret },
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

const routes = (run: Run) => run.calls.map((call) => call.route);

Deno.test(
  'una pasada entera: lista, borra en cada bucket y comprueba que no queda nada',
  async () => {
    const run = await callOnce({
      PURGE_ORPHANS_SECRET: SECRET,
      // En producción las claves llegan juntas, por nombre: manda la `default` y no la suelta.
      SUPABASE_SECRET_KEYS: JSON.stringify({ otra: 'no-es-esta', default: DB_KEY }),
      SUPABASE_SECRET_KEY: 'tampoco-esta',
    });

    assert.equal(run.status, 200);
    assert.deepEqual(run.body, { removed: 2 });
    assert.deepEqual(routes(run), [LIST, REMOVE_PHOTO, REMOVE_EXPORT, LIST]);
    assert.deepEqual(run.calls[0]?.body, {
      p_limit: 100,
    } satisfies Rpc['orphan_storage_objects']['Args']);
    assert.deepEqual(run.calls[1]?.body, { prefixes: [PHOTO] });
    assert.deepEqual(run.calls[2]?.body, { prefixes: [EXPORT] });
    for (const { route, headers } of run.calls) {
      assert.equal(headers.get('apikey'), DB_KEY, route);
      // El secreto que abre la función no sale de ella.
      assert.ok(![...headers.values()].some((value) => value.includes(SECRET)), route);
    }
  },
);

Deno.test('si Storage o la base fallan lo dice, y el fallo no deja de quién era', async () => {
  const failure = (event: string, answers: Replies) => ({ event, answers });
  for (const { event, answers } of [
    failure('purge_orphans.remove_failed', {
      [REMOVE_PHOTO]: () =>
        Response.json({ statusCode: '500', error: 'Internal', message: PHOTO }, { status: 500 }),
    }),
    failure('purge_orphans.list_failed', {
      [LIST]: () => Response.json({ code: 'XX000', message: PHOTO }, { status: 500 }),
    }),
  ]) {
    const run = await callOnce(
      { PURGE_ORPHANS_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY },
      { ...replies(), ...answers },
    );

    assert.equal(run.status, 500);
    assert.deepEqual(run.body, { error: { code: 'server' }, removed: 0 });
    assert.ok(run.logs.includes(`"event":"${event}"`), event);
    for (const secret of [PHOTO, DB_KEY, SECRET]) {
      assert.ok(!run.logs.includes(secret), secret);
    }
  }
});

Deno.test('sin el secreto configurado, o con otro, no toca nada', async () => {
  const missing = await callOnce(
    { PURGE_ORPHANS_SECRET: '', SUPABASE_SECRET_KEY: DB_KEY },
    replies(),
    '',
  );
  assert.equal(missing.status, 500);
  assert.deepEqual(missing.calls, []);

  const wrong = await callOnce(
    { PURGE_ORPHANS_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY },
    replies(),
    'otro-secreto',
  );
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.calls, []);
});
