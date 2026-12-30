// Prueba de `index.ts` con Deno de verdad (T8.12, ADR 0081): `deno test`, en el job `edge-check` del CI. La lógica (`handler.ts`,
// `expo.ts`, `messages.ts`) se prueba en Jest; aquí solo lo que Jest no ve: que las variables, las claves, los nombres de las
// funciones de la base y sus argumentos lleguen a donde tienen que llegar.
//
// Arranca la función en su propio proceso, como en producción, y le pone delante un servidor falso que hace de base de datos (PostgREST) y
// de Expo. Solo puede conectarse a esta máquina (`--allow-net`): si algo apuntara al Expo de verdad, la prueba fallaría en vez de enviar.
// Los datos de la base falsa llevan los tipos generados (`database.types.ts`): cambiar una función de la cola sin cambiar esto no compila.
import assert from 'node:assert/strict';

import type { Database } from '../../../src/core/supabase/database.types.ts';

type Rpc = Database['public']['Functions'];

// `Deno.serve` sin opciones, como lo llama `index.ts`.
const FUNCTION_URL = 'http://127.0.0.1:8000';
const SECRET = 'secreto-de-prueba';
const DB_KEY = 'clave-de-la-base';

const CLAIM = '/rest/v1/rpc/claim_push_messages';
const RECORD = '/rest/v1/rpc/record_push_results';
const CLAIM_RECEIPTS = '/rest/v1/rpc/claim_push_receipts';
const RECORD_RECEIPTS = '/rest/v1/rpc/record_push_receipts';
const SEND = '/--/api/v2/push/send';
const GET_RECEIPTS = '/--/api/v2/push/getReceipts';

const NOTICE_1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const NOTICE_2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const TOKEN_1 = 'bbbbbbbb-0000-4000-8000-000000000001';
const TOKEN_2 = 'bbbbbbbb-0000-4000-8000-000000000002';
const TICKET_1 = 'cccccccc-0000-4000-8000-000000000001';
const OLD_TICKET = 'cccccccc-0000-4000-8000-000000000009';

const CLAIMED: Rpc['claim_push_messages']['Returns'] = [
  {
    notification_id: NOTICE_1,
    kind: 'checkin_due',
    locale: 'es-ES',
    token_id: TOKEN_1,
    expo_token: 'ExponentPushToken[uno]',
  },
  {
    notification_id: NOTICE_2,
    kind: 'client_inactive',
    locale: 'es-ES',
    token_id: TOKEN_2,
    expo_token: 'ExponentPushToken[dos]',
  },
];
const PENDING_RECEIPTS: Rpc['claim_push_receipts']['Returns'] = [{ ticket_id: OLD_TICKET }];

interface Call {
  path: string;
  headers: Headers;
  body: unknown;
}

type Replies = Record<string, () => Response>;

const done = () => new Response(null, { status: 204 });

/** Todo va bien: un aviso sale, el otro es de un dispositivo que ya no existe, y hay un recibo pendiente de antes. */
const REPLIES: Replies = {
  [CLAIM]: () => Response.json(CLAIMED),
  [RECORD]: done,
  [CLAIM_RECEIPTS]: () => Response.json(PENDING_RECEIPTS),
  [RECORD_RECEIPTS]: done,
  [SEND]: () =>
    Response.json({
      data: [
        { status: 'ok', id: TICKET_1 },
        { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
      ],
    }),
  [GET_RECEIPTS]: () => Response.json({ data: { [OLD_TICKET]: { status: 'ok' } } }),
};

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
  replies: Replies = REPLIES,
  secret: string = SECRET,
): Promise<Run> {
  const calls: Call[] = [];
  const fake = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
    const path = new URL(req.url).pathname;
    calls.push({ path, headers: req.headers, body: await req.json() });
    return replies[path]?.() ?? new Response(null, { status: 404 });
  });
  const url = `http://127.0.0.1:${fake.addr.port}`;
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
    env: { ...system, SUPABASE_URL: url, EXPO_PUSH_BASE_URL: url, ...env },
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
      headers: { 'x-send-push-secret': secret },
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

const paths = (run: Run) => run.calls.map((call) => call.path);
const bodyOf = (run: Run, path: string) => run.calls.find((call) => call.path === path)?.body;

Deno.test('una pasada entera: reclama, envía, anota y mira los recibos', async () => {
  const run = await callOnce({ SEND_PUSH_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY });

  assert.equal(run.status, 200);
  assert.deepEqual(run.body, { sent: 1, failed: 1, receipts: 1 });
  assert.deepEqual(paths(run), [
    CLAIM,
    SEND,
    RECORD,
    CLAIM_RECEIPTS,
    GET_RECEIPTS,
    RECORD_RECEIPTS,
  ]);
  // Los argumentos de las cuatro funciones de la base, con sus nombres.
  assert.deepEqual(bodyOf(run, CLAIM), {
    p_limit: 50,
  } satisfies Rpc['claim_push_messages']['Args']);
  assert.deepEqual(bodyOf(run, CLAIM_RECEIPTS), {
    p_limit: 1000,
  } satisfies Rpc['claim_push_receipts']['Args']);
  assert.deepEqual(bodyOf(run, RECORD), {
    p_results: [
      {
        notification_id: NOTICE_1,
        token_id: TOKEN_1,
        ok: true,
        ticket_id: TICKET_1,
        error: null,
      },
      {
        notification_id: NOTICE_2,
        token_id: TOKEN_2,
        ok: false,
        ticket_id: null,
        error: 'DeviceNotRegistered',
      },
    ],
  } satisfies Rpc['record_push_results']['Args']);
  assert.deepEqual(bodyOf(run, RECORD_RECEIPTS), {
    p_receipts: [{ ticket_id: OLD_TICKET, error: null }],
  } satisfies Rpc['record_push_receipts']['Args']);
  // A Expo, cada mensaje para su dispositivo y solo con el id de su aviso.
  const sent = bodyOf(run, SEND) as { to: string; data: unknown }[];
  assert.deepEqual(
    sent.map(({ to, data }) => ({ to, data })),
    [
      { to: 'ExponentPushToken[uno]', data: { notificationId: NOTICE_1, type: 'checkin_due' } },
      { to: 'ExponentPushToken[dos]', data: { notificationId: NOTICE_2, type: 'client_inactive' } },
    ],
  );
  assert.deepEqual(bodyOf(run, GET_RECEIPTS), { ids: [OLD_TICKET] });
});

Deno.test('la clave de la base va solo a la base, y el token de Expo solo a Expo', async () => {
  const run = await callOnce({
    SEND_PUSH_SECRET: SECRET,
    // En producción las claves llegan juntas, por nombre: manda la `default` y no la suelta.
    SUPABASE_SECRET_KEYS: JSON.stringify({ otra: 'no-es-esta', default: DB_KEY }),
    SUPABASE_SECRET_KEY: 'tampoco-esta',
    EXPO_ACCESS_TOKEN: 'acceso-a-expo',
  });

  assert.equal(run.status, 200);
  assert.equal(run.calls.length, 6);
  for (const { path, headers } of run.calls) {
    const toExpo = path === SEND || path === GET_RECEIPTS;
    assert.equal(headers.get('apikey'), toExpo ? null : DB_KEY, path);
    assert.equal(headers.get('authorization'), `Bearer ${toExpo ? 'acceso-a-expo' : DB_KEY}`, path);
    // El secreto que abre la función no sale de ella.
    assert.ok(![...headers.values()].some((value) => value.includes(SECRET)), path);
  }
});

Deno.test('tras cambiar la clave de la base por otra con otro nombre, usa la nueva', async () => {
  const run = await callOnce({
    SEND_PUSH_SECRET: SECRET,
    SUPABASE_SECRET_KEYS: JSON.stringify({ nueva: DB_KEY }),
    // La antigua sigue puesta aunque esté desactivada: no puede ganar a la nueva.
    SUPABASE_SERVICE_ROLE_KEY: 'tampoco-esta',
  });

  assert.equal(run.status, 200);
  assert.equal(run.calls[0]?.path, CLAIM);
  assert.equal(run.calls[0]?.headers.get('apikey'), DB_KEY);
});

Deno.test(
  'si la base falla responde 500 y no deja nada de su mensaje en los registros',
  async () => {
    const run = await callOnce(
      {
        SEND_PUSH_SECRET: SECRET,
        SUPABASE_SECRET_KEYS: 'esto no es JSON',
        SUPABASE_SECRET_KEY: DB_KEY,
      },
      {
        ...REPLIES,
        [RECORD]: () =>
          Response.json(
            { code: '23514', message: 'falla la fila (ExponentPushToken[uno])', details: null },
            { status: 400 },
          ),
      },
    );

    assert.equal(run.status, 500);
    assert.deepEqual(run.body, { error: { code: 'server' } });
    // Los recibos se miran igual, y con la clave suelta porque la otra variable no valía.
    assert.ok(paths(run).includes(RECORD_RECEIPTS));
    assert.equal(run.calls[0]?.headers.get('apikey'), DB_KEY);
    assert.match(run.logs, /"event":"send_push\.send_crashed"/);
    for (const secret of ['ExponentPushToken', 'falla la fila', DB_KEY, SECRET, NOTICE_1]) {
      assert.ok(!run.logs.includes(secret), secret);
    }
  },
);

Deno.test('una respuesta de la base con otra forma no se envía', async () => {
  const run = await callOnce(
    { SEND_PUSH_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY },
    { ...REPLIES, [CLAIM]: () => Response.json([{ ...CLAIMED[0], expo_token: null }]) },
  );

  assert.equal(run.status, 500);
  assert.ok(!paths(run).includes(SEND));
});

Deno.test('sin el secreto configurado, o con otro, no toca ni la base ni Expo', async () => {
  const missing = await callOnce(
    { SEND_PUSH_SECRET: '', SUPABASE_SECRET_KEY: DB_KEY },
    REPLIES,
    '',
  );
  assert.equal(missing.status, 500);
  assert.deepEqual(missing.calls, []);

  const wrong = await callOnce(
    { SEND_PUSH_SECRET: SECRET, SUPABASE_SECRET_KEY: DB_KEY },
    REPLIES,
    'otro-secreto',
  );
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.calls, []);
});
