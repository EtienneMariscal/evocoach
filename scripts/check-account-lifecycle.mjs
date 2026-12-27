/**
 * El recorrido entero de una cuenta contra el Supabase LOCAL, con Auth, Storage y las Edge Functions de verdad (T9.11): una profesional y su clienta con fotos,
 * la copia de sus datos y el borrado de las dos. Al final no puede quedar ninguna fila que las nombre ni ningún archivo en el disco de Storage.
 *
 *   npx supabase start
 *   npm run test:account
 *
 * Crea sus propias cuentas, así que no gasta la semilla y se puede repetir. Arranca él las funciones, con secretos de un solo uso. Lo que la base borra o copia
 * tabla a tabla lo prueba `supabase/tests/database/055_account_leaves_nothing.test.sql`; aquí, lo que solo se ve con los servicios en marcha.
 */
import { Buffer } from 'node:buffer';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { crc32 } from 'node:zlib';

import { createClient } from '@supabase/supabase-js';

const CLI = join('node_modules', 'supabase', 'dist', 'supabase.js');
const docker = (args, input) => execFileSync('docker', args, { encoding: 'utf8', input }).trim();

const status = spawnSync(process.execPath, [CLI, 'status', '-o', 'json'], { encoding: 'utf8' });
const local = status.status === 0 ? JSON.parse(status.stdout) : {};
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(local.API_URL)) {
  process.stderr.write('Solo se ejecuta contra el Supabase local. Arráncalo: npx supabase start\n');
  process.exit(1);
}

let failures = 0;
function check(what, ok, detail = '') {
  failures += ok ? 0 : 1;
  process.stdout.write(`${ok ? '  bien ' : '  FALLO'} ${what}${ok ? '' : ` ${detail}`}\n`);
}
const equal = (what, actual, expected) => {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  check(what, a === b, `→ ${a}, y se esperaba ${b}`);
};
const section = (title) => process.stdout.write(`\n${title}\n`);

// La base y el disco de Storage, por dentro ---------------------------------------------------------------------------------------------------------------
const sql = (query) =>
  docker(
    'exec -i supabase_db_evocoach psql -U postgres -d postgres -X -q -A -t -v ON_ERROR_STOP=1'.split(
      ' ',
    ),
    query,
  );
const literal = (text) => `'${text.replaceAll("'", "''")}'`;
/** Las tablas de toda la base donde sale alguno de esos textos, en la columna que sea, y en cuántas filas. */
const traces = (texts) =>
  sql(`
    select coalesce(string_agg(tab || ' ' || n, ', ' order by tab), '') from (
      select c.oid::regclass::text as tab, (xpath('/row/n/text()', query_to_xml(format(
        'select count(*) as n from %s t where t::text ilike any (%L::text[])', c.oid::regclass,
        array[${texts.map((text) => literal(`%${text}%`)).join(', ')}]), false, true, '')))[1]::text::int as n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where c.relkind = 'r' and s.nspname <> 'information_schema' and s.nspname !~ '^pg_'
    ) found where n > 0;`);
const filesOnDisk = (userId) =>
  docker([
    'exec',
    'supabase_storage_evocoach',
    'find',
    '/mnt',
    '-type',
    'f',
    '-path',
    `*${userId}*`,
  ])
    .split('\n')
    .filter(Boolean).length;

// Los servicios ---------------------------------------------------------------------------------------------------------------------------------------------------
const client = (key = local.PUBLISHABLE_KEY) =>
  createClient(local.API_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = client(local.SECRET_KEY);
async function must(request) {
  const { data, error } = await request;
  if (error !== null) {
    throw new Error(`${error.code ?? error.name}: ${error.message}`);
  }
  return data;
}
/** Una función, con la sesión de una persona o con el secreto de su job. */
async function call(name, { token, secret, body = {} }) {
  const response = await fetch(`${local.API_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      apikey: local.PUBLISHABLE_KEY,
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
      ...(secret === undefined ? {} : { [`x-${name}-secret`]: secret }),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
/** Una URL firmada lleva el nombre interno del servidor. */
const reachable = (url) => url.replace(/^https?:\/\/[^/]+/, local.API_URL);

/** Los archivos de un `.zip` sin comprimir, leídos por su índice y con su suma comprobada. */
function unzip(zip) {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const files = new Map();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const header = zip.readUInt32LE(at + 42);
    const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
    const bytes = zip.subarray(start, start + zip.readUInt32LE(at + 24));
    if (zip.readUInt16LE(at + 10) !== 0 || crc32(bytes) !== zip.readUInt32LE(at + 16)) {
      throw new Error(`${name} no se puede leer`);
    }
    files.set(name, bytes);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

// Las dos personas ------------------------------------------------------------------------------------------------------------------------------------------------
const run = randomBytes(4).toString('hex');
async function signUp(role, name) {
  const email = `${role}-${run}@evocoach.test`;
  const password = randomBytes(18).toString('base64url');
  const { user } = await must(
    admin.auth.admin.createUser({ email, password, email_confirm: true }),
  );
  const api = client();
  const { session } = await must(api.auth.signInWithPassword({ email, password }));
  return { api, id: user.id, email, password, name, token: session.access_token };
}
/** Lo que delataría a una persona en cualquier sitio. */
const marks = (person) => [person.id, person.email, person.name];

/** Pide su copia, archivo a archivo, y la descarga entera. */
async function takeCopy(person) {
  let reply;
  do {
    reply = await call('export-my-data', { token: person.token, body: { action: 'prepare' } });
  } while (reply.status === 200 && reply.body.expiresAt === null);
  if (reply.status !== 200) {
    throw new Error(`export-my-data: ${reply.status} ${JSON.stringify(reply.body)}`);
  }
  const files = new Map();
  let url = '';
  for (let file = 1; file <= reply.body.files; file += 1) {
    const { body } = await call('export-my-data', {
      token: person.token,
      body: { action: 'download', file },
    });
    url = reachable(body.url);
    const zip = Buffer.from(await (await fetch(url)).arrayBuffer());
    for (const [name, bytes] of unzip(zip)) {
      files.set(name, bytes);
    }
  }
  return { files, url, data: JSON.parse(files.get('datos.json').toString('utf8')) };
}

/** Hace que ya hayan pasado los 14 días. */
const passGracePeriod = (person) =>
  sql(`update public.deletion_requests set requested_at = now() - interval '15 days', execute_after = now() - interval '1 day'
       where user_id = ${literal(person.id)};`);

async function journey(secrets) {
  section('Una profesional y su clienta');
  const pau = await signUp('pro', `Pau Huella ${run}`);
  const ana = await signUp('cli', `Ana Huella ${run}`);
  people.push(ana, pau);
  await must(
    pau.api.rpc('complete_onboarding', {
      p_role: 'professional',
      p_full_name: pau.name,
      p_specialties: ['nutrition'],
    }),
  );
  const { code } = await must(pau.api.rpc('create_invitation'));
  for (const purpose of ['health_data', 'progress_photos']) {
    await must(
      ana.api.rpc('record_consent', {
        p_purpose: purpose,
        p_granted: true,
        p_policy_version: '0.1',
      }),
    );
  }
  await must(
    ana.api.rpc('complete_onboarding', {
      p_role: 'client',
      p_full_name: ana.name,
      p_invitation_code: code,
    }),
  );
  const today = new Date().toISOString().slice(0, 10);
  await must(
    ana.api.from('body_measurements').insert({
      id: randomUUID(),
      client_id: ana.id,
      local_date: today,
      type: 'weight',
      value: 70.5,
      client_updated_at: new Date().toISOString(),
    }),
  );
  const photos = [1, 2, 3].map(() => ({ id: randomUUID(), bytes: randomBytes(40_000) }));
  const bucket = ana.api.storage.from('progress-photos');
  for (const { id, bytes } of photos) {
    const path = `${ana.id}/${id}.jpg`;
    await must(bucket.upload(path, bytes, { contentType: 'image/jpeg' }));
    await must(
      ana.api.from('progress_photos').insert({
        id,
        client_id: ana.id,
        local_date: today,
        pose: 'front',
        storage_path: path,
        width: 10,
        height: 10,
        size_bytes: bytes.length,
      }),
    );
  }
  // Y una que se subió sin que llegara a guardarse su fila.
  await must(
    bucket.upload(`${ana.id}/${randomUUID()}.jpg`, randomBytes(100), { contentType: 'image/jpeg' }),
  );
  await must(pau.api.rpc('log_client_access', { p_client_id: ana.id, p_action: 'view_client' }));
  const opened = await call('photo-access', { token: pau.token, body: { photoId: photos[0].id } });
  const photoUrl = reachable(opened.body.url);
  const seen = Buffer.from(await (await fetch(photoUrl)).arrayBuffer());
  check('la profesional abre una foto de su clienta', seen.equals(photos[0].bytes));

  section('La copia de los datos');
  const copy = await takeCopy(ana);
  const { tables } = copy.data;
  equal(
    'sale su peso',
    tables.body_measurements.map((row) => row.value),
    [70.5],
  );
  equal(
    'y quién ha abierto sus datos',
    tables.access_logs.map((row) => `${row.action} ${row.actor_name}`).sort(),
    [`view_client ${pau.name}`, `view_photo ${pau.name}`],
  );
  const copied = [...copy.files]
    .filter(([name]) => name.endsWith('.jpg'))
    .map(([, bytes]) => bytes);
  check(
    'sus tres fotos, byte a byte',
    copied.length === 3 && photos.every(({ bytes }) => copied.some((other) => other.equals(bytes))),
    `→ ${copied.length} fotos`,
  );
  const hers = await takeCopy(pau);
  const text = [...hers.files.values()].map((bytes) => bytes.toString('utf8')).join('\n');
  equal(
    'la de su profesional no la nombra',
    marks(ana).filter((trace) => text.includes(trace)),
    [],
  );
  const [firstPhoto, herCopy] = [
    `${ana.id}/${photos[0].id}.jpg`,
    new URL(copy.url).pathname.split('/exports/')[1],
  ];
  const taken = [
    await pau.api.storage.from('progress-photos').download(firstPhoto),
    await pau.api.storage.from('exports').download(herCopy),
  ];
  check(
    'ni puede bajar de Storage su foto o su copia',
    taken.every(({ data }) => data === null),
  );

  section('Se va la clienta');
  await must(ana.api.rpc('request_account_deletion'));
  equal(
    'su profesional deja de verla',
    await must(pau.api.from('body_measurements').select('id')),
    [],
  );
  const erase = (secret) => call('delete-account', { secret });
  equal('durante los 14 días no se borra', (await erase(secrets.deleteAccount)).body, {
    deleted: 0,
    failed: 0,
  });
  passGracePeriod(ana);
  equal('ni sin el secreto del job', (await erase('otro')).status, 401);
  // Las cuatro fotos y su copia.
  equal('hasta entonces siguen sus archivos', filesOnDisk(ana.id) >= 5, true);
  equal('pasado el plazo se borra', (await erase(secrets.deleteAccount)).body, {
    deleted: 1,
    failed: 0,
  });
  equal('no queda ningún archivo suyo en el disco', filesOnDisk(ana.id), 0);
  // El registro de Auth y los avisos que hablan de ella los quita la pasada diaria (ADR 0093).
  sql('select private.run_retention_job();');
  equal('ni una fila que la nombre en toda la base', traces(marks(ana)), '');
  equal('la URL de su foto ya no abre nada', (await fetch(photoUrl)).ok, false);
  equal('ni la de su copia', (await fetch(copy.url)).ok, false);
  const again = await client().auth.signInWithPassword({
    email: ana.email,
    password: ana.password,
  });
  equal('no puede volver a entrar', again.error?.code, 'invalid_credentials');
  equal('ni renovar su sesión', (await ana.api.auth.refreshSession()).error !== null, true);

  section('Su móvil, con la sesión que aún le vale una hora');
  equal('no lee nada', await must(ana.api.from('profiles').select('id')), []);
  const late = await bucket.upload(`${ana.id}/${randomUUID()}.jpg`, randomBytes(100), {
    contentType: 'image/jpeg',
  });
  check('ni sube nada', late.error !== null && filesOnDisk(ana.id) === 0, '→ la subida se aceptó');

  section('Se va la profesional');
  await must(pau.api.rpc('request_account_deletion'));
  passGracePeriod(pau);
  equal('se borra', (await erase(secrets.deleteAccount)).body, { deleted: 1, failed: 0 });
  equal('no queda ningún archivo suyo en el disco', filesOnDisk(pau.id), 0);
  sql('select private.run_retention_job();');
  equal('ni una fila que nombre a ninguna de las dos', traces([...marks(pau), ...marks(ana)]), '');
}

const people = [];
const folder = mkdtempSync(join(tmpdir(), 'evocoach-'));
const secrets = { deleteAccount: randomBytes(24).toString('hex') };
const envFile = join(folder, 'functions.env');
writeFileSync(envFile, `DELETE_ACCOUNT_SECRET=${secrets.deleteAccount}\n`);
const server = spawn(process.execPath, [CLI, 'functions', 'serve', '--env-file', envFile], {
  stdio: 'ignore',
});
try {
  // Lista cuando reconoce el secreto de esta vez: la que ya estuviera en marcha tiene otro, o ninguno.
  const ready = async () =>
    (await call('delete-account', { secret: secrets.deleteAccount }).catch(() => null))?.status ===
    200;
  for (let tries = 0; !(await ready()); tries += 1) {
    if (tries === 60 || server.exitCode !== null) {
      throw new Error('Las Edge Functions no han arrancado.');
    }
    await wait(1000);
  }
  await journey(secrets);
} catch (error) {
  failures += 1;
  process.stderr.write(`\nEl recorrido se ha parado: ${error.message}\n`);
} finally {
  // Si algo ha fallado, sus cuentas no se quedan en la base local.
  for (const { id } of people) {
    await admin.auth.admin.deleteUser(id);
  }
  server.kill();
  rmSync(folder, { recursive: true, force: true });
}
process.stdout.write(failures === 0 ? '\nTodo bien.\n' : `\n${failures} fallo(s).\n`);
process.exit(failures === 0 ? 0 : 1);
