import {
  createOutboxRepository,
  migrateDatabase,
  startSyncSession,
  wrapConnection,
  type NewOutboxEntry,
  type OutboxSender,
  type SessionRefresh,
  type SyncSession,
} from '@/core/offline';

import { createNodeSqliteConnection } from './node-sqlite';
import { createFakeTriggerSources } from './sync-sources';

export type TestSyncSession = {
  readonly session: SyncSession;
  /** El envío simulado: cambia su comportamiento con `send.mockImplementation(...)`. Por defecto sale bien. */
  readonly send: jest.MockedFunction<OutboxSender>;
  /** Las fuentes de avisos de mentira del motor (red, primer plano). */
  readonly sources: ReturnType<typeof createFakeTriggerSources>;
  /** Una escritura cualquiera para encolar (`weight`), con el id y la clave que se pidan. */
  readonly input: (id: string, overrides?: Partial<NewOutboxEntry>) => NewOutboxEntry;
};

/**
 * Una sesión de sincronización REAL (motor, disparadores y outbox sobre SQL en memoria) con el envío y las fuentes de aviso
 * simulados: para probar lo que enseña la cola sin módulos nativos. Quien la use la retira con `session.stop()` al acabar.
 */
export async function startTestSyncSession(
  options: {
    userId?: string;
    refresh?: () => Promise<SessionRefresh>;
  } = {},
): Promise<TestSyncSession> {
  const userId = options.userId ?? 'cli-1';
  const db = wrapConnection(createNodeSqliteConnection());
  await migrateDatabase(db);
  const repository = createOutboxRepository(db, userId);
  const sources = createFakeTriggerSources();
  const send = jest.fn<ReturnType<OutboxSender>, Parameters<OutboxSender>>(() => Promise.resolve());
  const session = await startSyncSession({
    userId,
    openOutbox: () => Promise.resolve({ repository, recreated: false }),
    closeOutbox: async () => {
      await repository.close();
    },
    send,
    refreshSession: options.refresh ?? (() => Promise.resolve('renewed')),
    sources: sources.sources,
    random: () => 0,
  });
  const input = (id: string, overrides: Partial<NewOutboxEntry> = {}): NewOutboxEntry => ({
    id,
    userId,
    entity: 'measurement',
    entityKey: `key-${id}`,
    op: 'upsert',
    payload: JSON.stringify({ type: 'weight', local_date: '2026-12-09' }),
    ...overrides,
  });
  return { session, send, sources, input };
}
