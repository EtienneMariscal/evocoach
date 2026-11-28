// SPIKE T0.13 - codigo DESECHABLE, no se fusiona. Mide expo-sqlite con y sin SQLCipher, la clave en
// expo-secure-store y el coste de abrir/escribir/leer. Datos 100 % sinteticos (sin datos de salud).
import { AESEncryptionKey, getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

export type SpikeMode = 'full' | 'reopen' | 'keyloss';
type Report = (line: string) => void;
type KeyMode = 'none' | 'raw' | 'passphrase';
type Metrics = Record<string, number[]>;

const KEY_NAME = 'spike.dbkey';
const PERSIST_DB = 'spike-persist.db';
const ROUNDS = 3;
const SINGLE_INSERTS = 200;
const BULK_ROWS = 5000;
const LOOKUPS = 500;
const BLOB_KB = 2048;
const COLD_OPENS = 5;
const SECURE_STORE_READS = 20;
const KEY_MODES: KeyMode[] = ['none', 'raw', 'passphrase'];

const now = (): number => performance.now();
const round = (n: number): number => Math.round(n * 100) / 100;
const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0
      ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
      : (sorted[mid] ?? 0);
  return round(value);
}

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const t0 = now();
  const value = await fn();
  return { ms: now() - t0, value };
}

function emit(report: Report, label: string, data: Record<string, unknown>): void {
  report(`${label} ${JSON.stringify(data)}`);
}

function push(metrics: Metrics, key: string, value: number): void {
  const list = metrics[key] ?? [];
  list.push(round(value));
  metrics[key] = list;
}

function keySql(mode: KeyMode, hex: string): string | null {
  if (mode === 'raw') return `PRAGMA key = "x'${hex}'"`;
  if (mode === 'passphrase') return `PRAGMA key = '${hex}'`;
  return null;
}

// PRAGMA key no falla si el binario no tiene SQLCipher: la consulta posterior fuerza la comprobacion.
async function openDb(name: string, mode: KeyMode, hex: string): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(name);
  try {
    const sql = keySql(mode, hex);
    if (sql !== null) await db.execAsync(sql);
    await db.getFirstAsync('SELECT count(*) AS n FROM sqlite_master');
    return db;
  } catch (e) {
    await db.closeAsync().catch(() => undefined);
    throw e;
  }
}

async function coldOpen(name: string, mode: KeyMode, hex: string): Promise<number> {
  const samples: number[] = [];
  for (let i = 0; i < COLD_OPENS; i++) {
    const t0 = now();
    const db = await openDb(name, mode, hex);
    samples.push(now() - t0);
    await db.closeAsync();
  }
  return median(samples);
}

async function envInfo(report: Report, mode: SpikeMode): Promise<void> {
  const name = 'spike-version.db';
  const dummy = toHex(await getRandomBytesAsync(32));
  await SQLite.deleteDatabaseAsync(name).catch(() => undefined);
  const db = await openDb(name, 'passphrase', dummy);
  const version = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  const kdf = await db.getFirstAsync<Record<string, number>>('PRAGMA kdf_iter');
  const page = await db.getFirstAsync<Record<string, number>>('PRAGMA cipher_page_size');
  await db.closeAsync();
  emit(report, 'ENV', { mode, cipherVersion: version?.cipher_version ?? null, kdf, page });
}

async function createKey(report: Report): Promise<string> {
  const bytes = await timed(() => getRandomBytesAsync(32));
  const aes = await timed(async () => (await AESEncryptionKey.generate()).encoded('hex'));
  const hex = toHex(bytes.value);
  const write = await timed(() => SecureStore.setItemAsync(KEY_NAME, hex));
  emit(report, 'KEY_CREATE', {
    getRandomBytesAsyncMs: round(bytes.ms),
    aesGenerateMs: round(aes.ms),
    aesHexLength: aes.value.length,
    secureStoreWriteMs: round(write.ms),
  });
  return hex;
}

async function secureStoreReads(report: Report): Promise<void> {
  const samples: number[] = [];
  for (let i = 0; i < SECURE_STORE_READS; i++) {
    const read = await timed(() => SecureStore.getItemAsync(KEY_NAME));
    samples.push(read.ms);
  }
  emit(report, 'SECURESTORE_READ', {
    n: SECURE_STORE_READS,
    medianMs: median(samples),
    maxMs: round(Math.max(...samples)),
    firstMs: round(samples[0] ?? 0),
  });
}

async function createPersistDb(hex: string): Promise<void> {
  await SQLite.deleteDatabaseAsync(PERSIST_DB).catch(() => undefined);
  const db = await openDb(PERSIST_DB, 'raw', hex);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);');
  await db.runAsync('INSERT INTO meta (k, v) VALUES (?, ?)', ['marker', 'created-by-spike']);
  await db.runAsync('INSERT INTO meta (k, v) VALUES (?, ?)', ['opens', '0']);
  await db.closeAsync();
}

async function reopenPersist(report: Report, hex: string): Promise<void> {
  const open = await timed(() => openDb(PERSIST_DB, 'raw', hex));
  const db = open.value;
  const marker = await db.getFirstAsync<{ v: string }>('SELECT v FROM meta WHERE k = ?', [
    'marker',
  ]);
  await db.runAsync('UPDATE meta SET v = CAST(v AS INTEGER) + 1 WHERE k = ?', ['opens']);
  const opens = await db.getFirstAsync<{ v: string }>('SELECT v FROM meta WHERE k = ?', ['opens']);
  await db.closeAsync();
  emit(report, 'REOPEN', {
    ok: marker?.v === 'created-by-spike',
    openMs: round(open.ms),
    opens: opens?.v ?? null,
  });
  const wrong = toHex(await getRandomBytesAsync(32));
  const attempts: [string, KeyMode, string][] = [
    ['wrongKey', 'raw', wrong],
    ['noKey', 'none', ''],
    ['rawKeyAsPassphrase', 'passphrase', hex],
  ];
  for (const [label, mode, key] of attempts) {
    try {
      const bad = await openDb(PERSIST_DB, mode, key);
      await bad.closeAsync();
      emit(report, 'OPEN_ATTEMPT', { label, opened: true });
    } catch (e) {
      emit(report, 'OPEN_ATTEMPT', { label, opened: false, error: errorMessage(e) });
    }
  }
}

async function keyLoss(report: Report): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_NAME);
  const afterDelete = await SecureStore.getItemAsync(KEY_NAME);
  const hex = await createKey(report);
  let opened = true;
  let error: string | null = null;
  try {
    const db = await openDb(PERSIST_DB, 'raw', hex);
    await db.closeAsync();
  } catch (e) {
    opened = false;
    error = errorMessage(e);
  }
  emit(report, 'KEYLOSS', { keyGoneAfterDelete: afterDelete === null, opened, error });
  if (!opened) {
    const recovery = await timed(() => createPersistDb(hex));
    emit(report, 'KEYLOSS_RECOVERY', { recreateMs: round(recovery.ms) });
  }
}

async function benchOnce(mode: KeyMode, hex: string, metrics: Metrics): Promise<void> {
  const name = `spike-bench-${mode}.db`;
  await SQLite.deleteDatabaseAsync(name).catch(() => undefined);
  const open = await timed(() => openDb(name, mode, hex));
  const db = open.value;
  push(metrics, `${mode}.firstOpenMs`, open.ms);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync(
    'CREATE TABLE outbox (id TEXT PRIMARY KEY, entity TEXT NOT NULL, payload TEXT NOT NULL, ' +
      'created_at INTEGER NOT NULL); CREATE INDEX outbox_entity ON outbox(entity); ' +
      'CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);',
  );
  const payload = (i: number): string => JSON.stringify({ i, note: 'x'.repeat(120) });
  const insert = 'INSERT INTO outbox (id, entity, payload, created_at) VALUES (?, ?, ?, ?)';

  const single = await timed(async () => {
    for (let i = 0; i < SINGLE_INSERTS; i++) {
      await db.runAsync(insert, [`s-${i}`, `e${i % 20}`, payload(i), i]);
    }
  });
  push(metrics, `${mode}.single200Ms`, single.ms);

  const bulk = await timed(() =>
    db.withTransactionAsync(async () => {
      for (let i = 0; i < BULK_ROWS; i++) {
        await db.runAsync(insert, [`b-${i}`, `e${i % 20}`, payload(i), i]);
      }
    }),
  );
  push(metrics, `${mode}.bulk5000Ms`, bulk.ms);

  const all = await timed(() => db.getAllAsync('SELECT id, entity, payload FROM outbox'));
  push(metrics, `${mode}.readAllMs`, all.ms);

  const lookups = await timed(async () => {
    for (let i = 0; i < LOOKUPS; i++) {
      await db.getFirstAsync('SELECT payload FROM outbox WHERE id = ?', [`b-${i * 7}`]);
    }
  });
  push(metrics, `${mode}.lookups500Ms`, lookups.ms);

  const blob = 'abcdefghijklmnopqrstuvwxyz012345'.repeat(32).repeat(BLOB_KB);
  const blobWrite = await timed(() =>
    db.runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', ['cache', blob]),
  );
  push(metrics, `${mode}.blob2MBWriteMs`, blobWrite.ms);
  const blobRead = await timed(() =>
    db.getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?', ['cache']),
  );
  push(metrics, `${mode}.blob2MBReadMs`, blobRead.ms);
  push(metrics, `${mode}.blobLengthOk`, blobRead.value?.v.length === blob.length ? 1 : 0);

  const wal = await db.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode');
  push(metrics, `${mode}.walOn`, wal?.journal_mode === 'wal' ? 1 : 0);
  await db.closeAsync();
  push(metrics, `${mode}.coldOpenMedianMs`, await coldOpen(name, mode, hex));
}

async function benchmarks(report: Report, hex: string): Promise<void> {
  const metrics: Metrics = {};
  for (let round_ = 0; round_ < ROUNDS; round_++) {
    for (const mode of KEY_MODES) {
      await benchOnce(mode, hex, metrics);
    }
  }
  for (const mode of KEY_MODES) {
    const summary: Record<string, number> = {};
    for (const [key, values] of Object.entries(metrics)) {
      if (key.startsWith(`${mode}.`)) summary[key.slice(mode.length + 1)] = median(values);
    }
    emit(report, `BENCH_${mode.toUpperCase()}`, { rounds: ROUNDS, median: summary });
  }
}

async function encryptionChecks(report: Report, hex: string): Promise<void> {
  const attempts: [string, string, KeyMode, string][] = [
    ['plainNoKey', 'spike-bench-none.db', 'none', ''],
    ['rawNoKey', 'spike-bench-raw.db', 'none', ''],
    ['rawWithKey', 'spike-bench-raw.db', 'raw', hex],
    ['passphraseNoKey', 'spike-bench-passphrase.db', 'none', ''],
    ['passphraseWithKey', 'spike-bench-passphrase.db', 'passphrase', hex],
  ];
  for (const [label, file, mode, key] of attempts) {
    try {
      const db = await openDb(file, mode, key);
      await db.closeAsync();
      emit(report, 'ENC_CHECK', { label, opened: true });
    } catch (e) {
      emit(report, 'ENC_CHECK', { label, opened: false, error: errorMessage(e) });
    }
  }
}

export async function runSpike(mode: SpikeMode, report: Report): Promise<void> {
  await envInfo(report, mode);
  if (mode === 'keyloss') {
    await keyLoss(report);
    return;
  }
  const stored = await timed(() => SecureStore.getItemAsync(KEY_NAME));
  let hex: string;
  if (stored.value === null) {
    if (mode === 'reopen') {
      emit(report, 'REOPEN', { ok: false, error: 'no hay clave en SecureStore' });
      return;
    }
    hex = await createKey(report);
    await createPersistDb(hex);
  } else {
    hex = stored.value;
    emit(report, 'KEY_EXISTS', { readMs: round(stored.ms), hexLength: hex.length });
  }
  await reopenPersist(report, hex);
  if (mode === 'reopen') return;
  await secureStoreReads(report);
  await benchmarks(report, hex);
  await encryptionChecks(report, hex);
}
