// Prueba de `index.ts` con Deno de verdad (T9.4, como la de `send-push`, ADR 0081): `deno test`, en el job `edge-check` del CI. La lógica
// (`handler.ts`) se prueba en Jest; aquí solo lo que Jest no ve: que las variables, la clave, las funciones de la base, Storage y Auth se
// llamen como toca y en su orden.
//
// Arranca la función en su propio proceso, como en producción, contra un servidor falso que hace de PostgREST, de Storage y de Auth. Solo puede
// conectarse a esta máquina (`--allow-net`). Los datos de la base falsa llevan los tipos generados: cambiar una de sus funciones sin cambiar
// esto no compila.
import assert from 'node:assert/strict';

import type { Database } from '../../../src/core/supabase/database.types.ts';

type Rpc = Database['public']['Functions'];

// `Deno.serve` sin opciones, como lo llama `index.ts`.
const FUNCTION_URL = 'http://127.0.0.1:8000';
const SECRET = 'secreto-de-prueba';
const DB_KEY = 'clave-de-la-base';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001';
const PHOTO = `${USER}/foto.jpg`;

const CLAIM = 'POST /rest/v1/rpc/claim_due_deletions';
const LIST = 'POST /rest/v1/rpc/account_storage_objects';
const REMOVE = 'DELETE /storage/v1/object/progress-photos';
// supabase-js lee el usuario antes de borrarlo, para poder devolverlo.
const GET_USER = `GET /auth/v1/admin/users/${USER}`;
const DELETE_USER = `DELETE /auth/v1/admin/users/${USER}`;

const CLAIMED: Rpc['claim_due_deletions']['Returns'] = [{ user_id: USER }];
const OBJECTS: Rpc['account_storage_objects']['Returns'] = [
  { bucket_id: 'progress-photos', name: PHOTO },
];

interface Call {
  route: string;
  headers: Headers;
  body: unknown;
}

type Replies = Record<string, () => Response>;

/** Todo va bien: una cuenta vencida con una foto, que sale en la lista hasta que se borra. */
function replies(): Replies {
  let removed = false;
  return {
    [CLAIM]: () => Response.json(CLAIMED),
    [LIST]: () => Response.json(removed ? [] : OBJECTS),
    [REMOVE]: () => {
      removed = true;
      return Response.json([{ name: PHOTO }]);
    },
    [GET_USER]: () => Response.json({ id: USER }),
    [DELETE_USER]: () => Response.json({}),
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
      headers: { 'x-delete-account-secret': secret },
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
  'una pasada entera: reclama, vacía Storage, comprueba que no queda nada y borra el usuario',
  async () => {
    const run = await callOnce({
      DELETE_ACCOUNT_SECRET: SECRET,
      // En producción las claves llegan juntas, por nombre: manda la `default` y no la suelta.
      SUPABASE_SECRET_KEYS: JSON.stringify({ otra: 'no-es-esta', default: DB_KEY }),
      SUPABASE_SECRET_KEY: 'tampoco-esta',
    });

    assert.equal(run.status, 200);
    assert.deepEqual(run.body, { deleted: 1, failed: 0 });
    assert.deepEqual(routes(run), [CLAIM, LIST, REMOVE, LIST, GET_USER, DELETE_USER]);
    assert.deepEqual(run.calls[0]?.body, {
      p_limit: 10,
    } satisfies Rpc['claim_due_deletions']['Args']);
    assert.deepEqual(run.calls[1]?.body, {
      p_user_id: USER,
      p_limit: 500,
    } satisfies Rpc['account_storage_objects']['Args']);
    assert.deepEqual(run.calls[2]?.body, { prefixes: [PHOTO] });
    // Borrado de verdad: con `true` Auth solo lo marcaría y las filas no caerían.
    assert.deepEqual(run.calls[5]?.body, { should_soft_delete: false });
    for (const { route, headers } of run.calls) {
      assert.equal(headers.get('apikey'), DB_KEY, route);
      // El secreto que abre la función no sale de ella.
      assert.ok(![...headers.values()].some((value) => value.includes(SECRET)), route);
    }
  },
);

Deno.test('si Storage falla no borra el usuario, y el fallo no deja de quién era', async () => {
  const run = await callOnce(
    { DELETE_ACCOUNT_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY },
    {
      ...replies(),
      [REMOVE]: () =>
        Response.json({ statusCode: '500', error: 'Internal', message: PHOTO }, { status: 500 }),
    },
  );

  assert.equal(run.status, 500);
  assert.deepEqual(run.body, { deleted: 0, failed: 1 });
  assert.ok(!routes(run).includes(DELETE_USER));
  assert.match(run.logs, /"event":"delete_account\.storage_failed"/);
  for (const secret of [USER, DB_KEY, SECRET]) {
    assert.ok(!run.logs.includes(secret), secret);
  }
});

Deno.test('si Auth no borra el usuario, no la da por borrada', async () => {
  const run = await callOnce(
    { DELETE_ACCOUNT_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY },
    {
      ...replies(),
      [DELETE_USER]: () => Response.json({ code: 500, msg: `error ${USER}` }, { status: 500 }),
    },
  );

  assert.deepEqual(run.body, { deleted: 0, failed: 1 });
  assert.ok(routes(run).includes(DELETE_USER));
  assert.match(run.logs, /"event":"delete_account\.user_failed"/);
  assert.ok(!run.logs.includes(USER));
});

Deno.test('sin el secreto configurado, o con otro, no toca nada', async () => {
  const missing = await callOnce(
    { DELETE_ACCOUNT_SECRET: '', SUPABASE_SECRET_KEY: DB_KEY },
    replies(),
    '',
  );
  assert.equal(missing.status, 500);
  assert.deepEqual(missing.calls, []);

  const wrong = await callOnce(
    { DELETE_ACCOUNT_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY },
    replies(),
    'otro-secreto',
  );
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.calls, []);
});
