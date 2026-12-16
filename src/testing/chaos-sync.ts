import { checkinAnswerSchema, upsertSetLogsSchema } from '@contracts/sync';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

import {
  createOutboxRepository,
  createRpcSender,
  entityKeyOf,
  enqueueSyncWrite,
  migrateDatabase,
  parseSyncWrite,
  setActiveSyncSession,
  startSyncSession,
  wrapConnection,
  type OutboxEntry,
  type OutboxStatus,
  type RpcClient,
  type SqliteConnection,
  type SyncSession,
  type SyncWrite,
} from '@/core/offline';

import { createNodeSqliteConnection } from './node-sqlite';
import { createFakeTriggerSources } from './sync-sources';

/**
 * Un banco de pruebas de CAOS para la sincronización (T6.11, ADR 0002): la outbox (SQL real), el motor y el emisor REALES contra un
 * servidor de mentira que repite la semántica de la migración 022 (último escritor gana por clave natural, borrados con `<=` y sin
 * lápida, series que exigen su entreno) y al que se le puede estropear el tiempo: sin red, peticiones y respuestas perdidas, 5xx,
 * 401, envíos que se quedan colgados y rechazos definitivos (`plan_archived`). La app se puede «matar» a lo bruto (su conexión
 * deja de responder, sin cierre limpio) y volver a abrir sobre la MISMA base, como al cerrarla Android en pleno envío.
 *
 * Todo es determinista: el azar sale de una semilla y el tiempo es el de los temporizadores falsos de Jest (quien lo use llama a
 * `jest.useFakeTimers()`). Lo que NO imita: una petición expirada que llega al servidor DESPUÉS de otra posterior (el ADR 0002 lo
 * deja como riesgo conocido, no hay lápidas) ni SQLCipher, la red o el móvil.
 */
export const CHAOS_USER = 'user-chaos';

export type Rng = () => number;

/** mulberry32: un generador con semilla (el mismo número da siempre la misma historia). */
export function seededRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Los datos: un universo pequeño (pocas claves, así las escrituras se pisan y se cruzan a menudo).
// ---------------------------------------------------------------------------------------------

export const uuid = (n: number): string =>
  `0193c3a4-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
/** Un instante único y creciente por escritura (el `client_updated_at`): el número de la escritura en segundos. */
export const stamp = (n: number): string => new Date(Date.UTC(2026, 11, 9, 10, 0, n)).toISOString();

export const DAYS = ['2026-12-09', '2026-12-10'] as const;
export const MEALS = [uuid(1), uuid(2), uuid(3)] as const;
export const EXERCISES = [uuid(21), uuid(22)] as const;
export const WORKOUTS = [uuid(31), uuid(32), uuid(33)] as const;
export const CHECKINS = [uuid(51), uuid(52)] as const;
const CHECKIN_QUESTIONS = [uuid(61), uuid(62)] as const;
const PLAN_DAY = uuid(40);
const MEASURE_TYPES = ['weight', 'waist'] as const;

/** La comida y el entreno cuyas escrituras rechaza el servidor mientras no se «levante» el plan archivado. */
export const POISONED_MEAL = MEALS[2];
export const POISONED_WORKOUT = WORKOUTS[2];

/** El id del REGISTRO (no el de la fila de la cola): el mismo para la misma clave natural, como el que guarda la app. */
const recordIds = new Map<string, string>();
function recordId(key: string): string {
  let id = recordIds.get(key);
  if (id === undefined) {
    id = uuid(0x1000 + recordIds.size);
    recordIds.set(key, id);
  }
  return id;
}

export const mealMark = (
  meal: string,
  day: string,
  n: number,
  status: 'done' | 'skipped' = 'done',
): SyncWrite => ({
  entity: 'meal_completion',
  op: 'upsert',
  payload: {
    id: recordId(`meal:${meal}:${day}`),
    meal_id: meal,
    local_date: day,
    status,
    client_updated_at: stamp(n),
  },
});
export const mealUnmark = (meal: string, day: string, n: number): SyncWrite => ({
  entity: 'meal_completion',
  op: 'delete',
  payload: { meal_id: meal, local_date: day, client_updated_at: stamp(n) },
});
export const weigh = (
  type: (typeof MEASURE_TYPES)[number],
  day: string,
  value: number,
  n: number,
): SyncWrite => ({
  entity: 'measurement',
  op: 'upsert',
  payload: {
    id: recordId(`measurement:${type}:${day}`),
    type,
    local_date: day,
    value,
    client_updated_at: stamp(n),
  },
});
export const workoutStart = (id: string, n: number): SyncWrite => ({
  entity: 'workout',
  op: 'upsert',
  payload: {
    id,
    plan_day_id: PLAN_DAY,
    local_date: DAYS[0],
    status: 'in_progress',
    started_at: stamp(n),
    finished_at: null,
    client_updated_at: stamp(n),
  },
});
export const workoutFinish = (id: string, startedAtN: number, n: number): SyncWrite => ({
  entity: 'workout',
  op: 'upsert',
  payload: {
    id,
    plan_day_id: PLAN_DAY,
    local_date: DAYS[0],
    status: 'completed',
    started_at: stamp(startedAtN),
    finished_at: stamp(n),
    client_updated_at: stamp(n),
  },
});
/** El envío de un check-in con dos respuestas: se envía UNA vez por check-in, sin hora de último escritor. */
export const checkinSubmit = (id: string, n: number): SyncWrite => ({
  entity: 'checkin',
  op: 'submit',
  payload: {
    checkin_id: id,
    answers: [
      { question_id: CHECKIN_QUESTIONS[0], value: 1 + (n % 10) },
      { question_id: CHECKIN_QUESTIONS[1], value: 'todo bien' },
    ],
    submitted_at: stamp(n),
  },
});
export const workoutDiscard = (id: string, n: number): SyncWrite => ({
  entity: 'workout',
  op: 'delete',
  payload: { id, client_updated_at: stamp(n) },
});
export const setDone = (
  workout: string,
  exercise: string,
  index: number,
  reps: number,
  n: number,
): SyncWrite => ({
  entity: 'workout_set',
  op: 'upsert',
  payload: {
    id: recordId(`set:${workout}:${exercise}:${index}`),
    workout_log_id: workout,
    routine_exercise_id: exercise,
    set_index: index,
    reps,
    weight_kg: 40,
    rpe: null,
    client_updated_at: stamp(n),
  },
});
export const setUndone = (
  workout: string,
  exercise: string,
  index: number,
  n: number,
): SyncWrite => ({
  entity: 'workout_set',
  op: 'delete',
  payload: {
    workout_log_id: workout,
    routine_exercise_id: exercise,
    set_index: index,
    client_updated_at: stamp(n),
  },
});

// ---------------------------------------------------------------------------------------------
// El servidor: el estado que deja cada escritura (la semántica de la migración 022).
// ---------------------------------------------------------------------------------------------

export type ServerState = {
  readonly meals: Map<string, { status: string; at: string }>;
  readonly measurements: Map<string, { value: number; at: string }>;
  readonly workouts: Map<
    string,
    { status: string; startedAt: string | null; finishedAt: string | null; at: string }
  >;
  readonly sets: Map<string, { reps: number; at: string }>;
  /** Los check-ins enviados, con cuántas respuestas llevaban: se envían una sola vez. */
  readonly checkins: Map<string, { answers: number }>;
};

export const emptyServerState = (): ServerState => ({
  meals: new Map(),
  measurements: new Map(),
  workouts: new Map(),
  sets: new Map(),
  checkins: new Map(),
});

/** Sin lápida: lo que vale es el estado, no el historial. Ordenado para compararlo con `toEqual`. */
export function snapshotOf(state: ServerState): Record<string, Record<string, unknown>> {
  const sorted = (map: Map<string, unknown>): Record<string, unknown> =>
    Object.fromEntries([...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return {
    meals: sorted(state.meals),
    measurements: sorted(state.measurements),
    workouts: sorted(state.workouts),
    sets: sorted(state.sets),
    checkins: sorted(state.checkins),
  };
}

/** `applied` cambió algo, `stale` no (una hora igual o más antigua), `not_found` es una serie de un entreno que no existe. */
export type ApplyOutcome = 'applied' | 'stale' | 'not_found';

export function applyWrite(state: ServerState, write: SyncWrite): ApplyOutcome {
  switch (write.entity) {
    case 'meal_completion': {
      const key = `${write.payload.meal_id}:${write.payload.local_date}`;
      const current = state.meals.get(key);
      if (write.op === 'delete') {
        if (current === undefined || current.at > write.payload.client_updated_at) {
          return 'stale';
        }
        state.meals.delete(key);
        return 'applied';
      }
      if (current !== undefined && current.at >= write.payload.client_updated_at) {
        return 'stale';
      }
      state.meals.set(key, { status: write.payload.status, at: write.payload.client_updated_at });
      return 'applied';
    }
    case 'measurement': {
      const key = `${write.payload.type}:${write.payload.local_date}`;
      const current = state.measurements.get(key);
      if (current !== undefined && current.at >= write.payload.client_updated_at) {
        return 'stale';
      }
      state.measurements.set(key, {
        value: write.payload.value,
        at: write.payload.client_updated_at,
      });
      return 'applied';
    }
    case 'workout': {
      if (write.op === 'delete') {
        // Un DELETE directo por id (sin hora): se lleva sus series en cascada.
        const existed = state.workouts.delete(write.payload.id);
        for (const key of [...state.sets.keys()]) {
          if (key.startsWith(`${write.payload.id}:`)) {
            state.sets.delete(key);
          }
        }
        return existed ? 'applied' : 'stale';
      }
      const current = state.workouts.get(write.payload.id);
      if (current !== undefined && current.at >= write.payload.client_updated_at) {
        return 'stale';
      }
      state.workouts.set(write.payload.id, {
        status: write.payload.status,
        startedAt: write.payload.started_at,
        finishedAt: write.payload.finished_at,
        at: write.payload.client_updated_at,
      });
      return 'applied';
    }
    case 'workout_set': {
      const key = `${write.payload.workout_log_id}:${write.payload.routine_exercise_id}:${write.payload.set_index}`;
      const current = state.sets.get(key);
      if (write.op === 'delete') {
        if (current === undefined || current.at > write.payload.client_updated_at) {
          return 'stale';
        }
        state.sets.delete(key);
        return 'applied';
      }
      if (!state.workouts.has(write.payload.workout_log_id)) {
        return 'not_found';
      }
      if (current !== undefined && current.at >= write.payload.client_updated_at) {
        return 'stale';
      }
      state.sets.set(key, { reps: write.payload.reps, at: write.payload.client_updated_at });
      return 'applied';
    }
    case 'checkin': {
      // Se envía una sola vez: un segundo envío del mismo check-in no cambia nada (el servidor lo rechaza con `already_submitted`).
      if (state.checkins.has(write.payload.checkin_id)) {
        return 'stale';
      }
      state.checkins.set(write.payload.checkin_id, { answers: write.payload.answers.length });
      return 'applied';
    }
  }
}

/** Lo que identifica UNA escritura en lo que ve el servidor (el borrado de un entreno no lleva hora en su llamada). */
export function deliveryIdOf(write: SyncWrite): string {
  if (write.entity === 'checkin') {
    return `${entityKeyOf(write)}|submit`; // Un check-in se envía una vez: no lleva hora de último escritor.
  }
  return write.entity === 'workout' && write.op === 'delete'
    ? `${entityKeyOf(write)}|delete`
    : `${entityKeyOf(write)}|${write.payload.client_updated_at}`;
}

/** Lo que llegó al servidor, en orden de llegada (un envío perdido ANTES de llegar no cuenta). */
export type Arrival = { readonly key: string; readonly id: string; readonly at: string };

/** La hora de un borrado de entreno, que no la lleva: más tarde que ninguna, para que el orden por clave la ponga la última. */
const LATEST = '9999';

export type Weather = {
  /** Sin red: toda llamada falla antes de salir. */
  readonly down: boolean;
  /** La petición se pierde antes de llegar. */
  readonly loseRequest: number;
  /** Llega y se aplica, pero la respuesta se pierde (el cliente no sabe que salió bien). */
  readonly loseResponse: number;
  /** El servidor responde 5xx sin haber aplicado nada. */
  readonly serverError: number;
  /** El servidor responde 401 (sesión caducada). */
  readonly auth: number;
  /** La llamada se queda colgada, antes o después de aplicarse (el motor la da por perdida a los 30 s). */
  readonly hang: number;
};

const NONE: Weather = {
  down: false,
  loseRequest: 0,
  loseResponse: 0,
  serverError: 0,
  auth: 0,
  hang: 0,
};
export const WEATHER = {
  calm: NONE,
  offline: { ...NONE, down: true },
  /** Pierde respuestas y falla a ratos, pero casi todo llega. */
  drizzle: { ...NONE, loseResponse: 0.25, serverError: 0.1 },
  /** Todo a la vez. */
  storm: {
    ...NONE,
    loseRequest: 0.15,
    loseResponse: 0.2,
    serverError: 0.12,
    auth: 0.08,
    hang: 0.1,
  },
  /** Toda respuesta se pierde: el servidor recibe lo mismo una y otra vez. */
  deaf: { ...NONE, loseResponse: 1 },
  /** La mayoría de las llamadas se quedan colgadas: la app se cierra con un envío en el aire. */
  stuck: { ...NONE, hang: 0.7 },
  /** La sesión caduca casi siempre: dos 401 seguidos pausan la cola hasta que se renueve. */
  expired: { ...NONE, auth: 0.7 },
} as const satisfies Record<string, Weather>;

type Reply = { data: unknown; error: unknown };
const reject = (code: string, message: string, status?: number): Reply => ({
  data: null,
  error: { code, message, details: null, hint: null, ...(status === undefined ? {} : { status }) },
});

export type ChaosServer = {
  readonly client: RpcClient;
  readonly state: ServerState;
  readonly arrivals: Arrival[];
  setWeather(next: Weather): void;
  /** Las comidas y los entrenos cuyas escrituras se rechazan con `plan_archived`. */
  readonly poisoned: Set<string>;
  calls(): number;
};

export function createChaosServer(rng: Rng): ChaosServer {
  const state = emptyServerState();
  const arrivals: Arrival[] = [];
  const poisoned = new Set<string>();
  let weather: Weather = WEATHER.calm;
  let calls = 0;

  const isPoisoned = (write: SyncWrite): boolean => {
    if (write.op === 'delete') {
      return false; // Quitar nunca ha dependido del plan.
    }
    if (write.entity === 'meal_completion') {
      return poisoned.has(write.payload.meal_id);
    }
    if (write.entity === 'workout') {
      return poisoned.has(write.payload.id);
    }
    if (write.entity === 'checkin') {
      return poisoned.has(write.payload.checkin_id);
    }
    return write.entity === 'workout_set' && poisoned.has(write.payload.workout_log_id);
  };

  function receive(write: SyncWrite, at: string): Promise<Reply> {
    calls += 1;
    const lost = (): Promise<Reply> => Promise.reject(new TypeError('Network request failed'));
    if (weather.down || rng() < weather.loseRequest) {
      return lost();
    }
    if (rng() < weather.auth) {
      return Promise.resolve(reject('PGRST301', 'JWT expired', 401));
    }
    const hangs = rng() < weather.hang;
    const hangsBefore = hangs && rng() < 0.5;
    if (hangsBefore) {
      return new Promise<Reply>(() => undefined);
    }
    arrivals.push({ key: entityKeyOf(write), id: deliveryIdOf(write), at });
    if (rng() < weather.serverError) {
      return Promise.resolve(reject('XX000', 'internal_error', 500));
    }
    let reply: Reply = { data: null, error: null };
    if (isPoisoned(write)) {
      // Una comida o un entreno de un plan archivado; un check-in al que ya le falta una respuesta obligatoria.
      reply = reject('P0001', write.entity === 'checkin' ? 'validation' : 'plan_archived');
    } else {
      const outcome = applyWrite(state, write);
      if (outcome === 'not_found') {
        reply = reject('P0001', 'not_found');
      } else if (outcome === 'stale' && write.entity === 'checkin') {
        reply = reject('P0001', 'already_submitted');
      }
    }
    if (hangs) {
      return new Promise<Reply>(() => undefined);
    }
    if (rng() < weather.loseResponse) {
      return lost();
    }
    return Promise.resolve(reply);
  }

  const client: RpcClient = {
    upsert_meal_completion: (args) =>
      receive(
        {
          entity: 'meal_completion',
          op: 'upsert',
          payload: {
            id: args.p_id,
            meal_id: args.p_meal_id,
            local_date: args.p_local_date,
            status: args.p_status,
            client_updated_at: args.p_client_updated_at,
          },
        },
        args.p_client_updated_at,
      ),
    delete_meal_completion: (args) =>
      receive(
        {
          entity: 'meal_completion',
          op: 'delete',
          payload: {
            meal_id: args.p_meal_id,
            local_date: args.p_local_date,
            client_updated_at: args.p_client_updated_at,
          },
        },
        args.p_client_updated_at,
      ),
    upsert_measurement: (args) =>
      receive(
        {
          entity: 'measurement',
          op: 'upsert',
          payload: {
            id: args.p_id,
            type: args.p_type,
            local_date: args.p_local_date,
            value: args.p_value,
            client_updated_at: args.p_client_updated_at,
          },
        },
        args.p_client_updated_at,
      ),
    upsert_workout_log: (args) =>
      receive(
        {
          entity: 'workout',
          op: 'upsert',
          payload: {
            id: args.p_id,
            plan_day_id: args.p_plan_day_id,
            local_date: args.p_local_date,
            status: args.p_status,
            started_at: args.p_started_at,
            finished_at: args.p_finished_at,
            client_updated_at: args.p_client_updated_at,
          },
        },
        args.p_client_updated_at,
      ),
    delete_workout_log: (args) =>
      receive(
        { entity: 'workout', op: 'delete', payload: { id: args.p_id, client_updated_at: LATEST } },
        LATEST,
      ),
    // Cada fila de la cola es un lote de UNA serie (`rpc-sender.ts`).
    upsert_set_logs: (args) => {
      // El tipo generado de `p_sets` es JSON suelto: se lee con el mismo contrato que usa la cola.
      const sets = upsertSetLogsSchema.parse(args.p_sets);
      const [first] = sets;
      if (sets.length !== 1 || first === undefined) {
        throw new Error('chaos server: a set batch is always one set');
      }
      return receive(
        { entity: 'workout_set', op: 'upsert', payload: first },
        first.client_updated_at,
      );
    },
    delete_set_log: (args) =>
      receive(
        {
          entity: 'workout_set',
          op: 'delete',
          payload: {
            workout_log_id: args.p_workout_log_id,
            routine_exercise_id: args.p_routine_exercise_id,
            set_index: args.p_set_index,
            client_updated_at: args.p_client_updated_at,
          },
        },
        args.p_client_updated_at,
      ),
    submit_checkin: (args) => {
      // El tipo generado de `p_answers` es JSON suelto: se lee con el mismo contrato que usa la cola.
      const answers = z.array(checkinAnswerSchema).parse(args.p_answers);
      return receive(
        {
          entity: 'checkin',
          op: 'submit',
          payload: {
            checkin_id: args.p_checkin_id,
            answers,
            ...(args.p_submitted_at === undefined ? {} : { submitted_at: args.p_submitted_at }),
          },
        },
        args.p_submitted_at ?? '',
      );
    },
  };

  return {
    client,
    state,
    arrivals,
    poisoned,
    setWeather: (next) => {
      weather = next;
    },
    calls: () => calls,
  };
}

// ---------------------------------------------------------------------------------------------
// El mundo: la app (outbox + motor sobre una base que sobrevive a los cierres), el servidor y el libro de lo escrito.
// ---------------------------------------------------------------------------------------------

type App = {
  readonly session: SyncSession;
  readonly sources: ReturnType<typeof createFakeTriggerSources>;
  /** Corta la conexión a la base: lo que no estaba confirmado se pierde, como al matar el proceso. */
  readonly kill: () => void;
};

/** Una conexión que, tras `kill`, rechaza todo (la base y su contenido siguen ahí para quien la abra de nuevo). */
function killable(connection: SqliteConnection): {
  connection: SqliteConnection;
  kill: () => void;
} {
  let dead = false;
  const guard = <Result>(work: () => Promise<Result>): Promise<Result> =>
    dead ? Promise.reject(new Error('process killed')) : work();
  return {
    kill: () => {
      dead = true;
    },
    connection: {
      execAsync: (source) => guard(() => connection.execAsync(source)),
      runAsync: (source, params) => guard(() => connection.runAsync(source, params)),
      getAllAsync: (source, params) => guard(() => connection.getAllAsync(source, params)),
      withTransactionAsync: (task) => guard(() => connection.withTransactionAsync(task)),
      // Cerrar la sesión no cierra la base compartida (la siguiente apertura la usa).
      closeAsync: () => Promise.resolve(),
    },
  };
}

export type ChaosWorld = {
  readonly rng: Rng;
  readonly server: ChaosServer;
  /** Todo lo que la persona ha escrito, en orden (lo que la cola tiene que acabar entregando). */
  readonly ledger: readonly SyncWrite[];
  /** Las escrituras que la persona descartó a mano (no deben llegar). */
  readonly discarded: Set<string>;
  readonly session: () => SyncSession;
  readonly sources: () => ReturnType<typeof createFakeTriggerSources>;
  /** El número de la siguiente escritura (su hora y su orden). */
  next(): number;
  open(): Promise<void>;
  /** Mata la app a lo bruto: la base queda como estaba y nadie la usa. */
  kill(): Promise<void>;
  /** Mata la app a lo bruto y la vuelve a abrir sobre la misma base. */
  restart(): Promise<void>;
  /**
   * Cuenta las filas de la cola leyendo la base por otra conexión: lo que ha quedado guardado, esté la app viva o no. Comparte la base
   * en memoria con la app y se salta su serialización: úsalo con el motor quieto (tras `flush`), no a mitad de una escritura.
   */
  peek(): Promise<Record<OutboxStatus, number>>;
  write(write: SyncWrite): Promise<void>;
  /** Deja que el motor avance hasta quedarse esperando algo (un envío colgado, una espera). */
  flush(): Promise<void>;
  advance(ms: number): Promise<void>;
  rows(): Promise<OutboxEntry[]>;
  /** Lo que el servidor debería tener si llegara todo lo escrito (menos `skip` y lo descartado). */
  expected(skip?: (write: SyncWrite) => boolean): Record<string, Record<string, unknown>>;
  /** Buen tiempo, red y sesión: deja que la cola entregue todo lo que pueda. */
  settle(): Promise<void>;
  /** Lo que no puede ser cierto nunca, en ningún momento: lanza si no lo es. */
  checkInvariants(): Promise<void>;
  dispose(): Promise<void>;
};

const writeIdOf = (write: SyncWrite): string => deliveryIdOf(write);

export async function createChaosWorld(seed: number): Promise<ChaosWorld> {
  const rng = seededRng(seed);
  const server = createChaosServer(rng);
  const database = new DatabaseSync(':memory:');
  const ledger: SyncWrite[] = [];
  const discarded = new Set<string>();
  let counter = 0;
  let app: App | null = null;

  const current = (): App => {
    if (app === null) {
      throw new Error('chaos world: the app is not open');
    }
    return app;
  };

  async function open(): Promise<void> {
    const { connection, kill } = killable(createNodeSqliteConnection(database));
    const db = wrapConnection(connection);
    await migrateDatabase(db);
    const repository = createOutboxRepository(db, CHAOS_USER);
    const sources = createFakeTriggerSources();
    const session = await startSyncSession({
      userId: CHAOS_USER,
      openOutbox: () => Promise.resolve({ repository, recreated: false }),
      closeOutbox: () => Promise.resolve(),
      send: createRpcSender(server.client),
      refreshSession: () => Promise.resolve('renewed'),
      sources: sources.sources,
      random: rng,
    });
    setActiveSyncSession(session);
    app = { session, sources, kill };
  }

  async function close(): Promise<void> {
    const running = app;
    app = null;
    if (running === null) {
      return;
    }
    running.kill();
    setActiveSyncSession(null);
    // Para el motor y quita los temporizadores; lo que intente escribir en la base muerta falla, como si el proceso no existiera.
    await running.session.stop().catch(() => undefined);
  }

  const flush = async (): Promise<void> => {
    await jest.advanceTimersByTimeAsync(0);
  };

  /** Por clave, las llegadas al servidor nunca van hacia atrás: una escritura no puede llegar antes que una anterior suya. */
  function checkArrivalOrder(): void {
    const last = new Map<string, string>();
    for (const arrival of server.arrivals) {
      const before = last.get(arrival.key);
      if (before !== undefined && arrival.at < before) {
        throw new Error(
          `order: ${arrival.key} received ${arrival.at} after ${before} (arrivals: ${server.arrivals.length})`,
        );
      }
      last.set(arrival.key, arrival.at);
    }
  }

  async function checkInvariants(): Promise<void> {
    const rows = await current().session.repository.list();
    // Nada duplicado en la cola: ni dos filas con el mismo id ni dos con la misma escritura.
    const writes = rows.map((row) => writeIdOf(parseSyncWrite(row)));
    if (new Set(rows.map((row) => row.id)).size !== rows.length) {
      throw new Error('queue: two rows share an id');
    }
    if (new Set(writes).size !== writes.length) {
      throw new Error(`queue: a write is queued twice (${writes.join(', ')})`);
    }
    // Nada se pierde: una escritura que ya no está en la cola ha llegado al servidor (o la descartó la persona).
    const queued = new Set(writes);
    const arrived = new Set(server.arrivals.map((arrival) => arrival.id));
    for (const write of ledger) {
      const id = writeIdOf(write);
      if (!queued.has(id) && !arrived.has(id) && !discarded.has(id)) {
        throw new Error(`lost: ${id} is neither queued nor delivered`);
      }
    }
    checkArrivalOrder();
  }

  const world: ChaosWorld = {
    rng,
    server,
    ledger,
    discarded,
    session: () => current().session,
    sources: () => current().sources,
    next: () => {
      counter += 1;
      return counter;
    },
    open,
    kill: close,
    peek: () =>
      createOutboxRepository(
        wrapConnection(createNodeSqliteConnection(database)),
        CHAOS_USER,
      ).counts(),
    restart: async () => {
      await close();
      await open();
    },
    write: async (write) => {
      await enqueueSyncWrite(CHAOS_USER, write);
      ledger.push(write);
    },
    flush,
    advance: async (ms) => {
      await jest.advanceTimersByTimeAsync(ms);
    },
    rows: () => current().session.repository.list(),
    expected: (skip) => {
      const state = emptyServerState();
      for (const write of ledger) {
        if (!discarded.has(writeIdOf(write)) && skip?.(write) !== true) {
          applyWrite(state, write);
        }
      }
      return snapshotOf(state);
    },
    settle: async () => {
      server.setWeather(WEATHER.calm);
      current().sources.online(true);
      current().sources.renewed(CHAOS_USER);
      for (let round = 0; round < 3; round += 1) {
        // Pasado el tiempo, los envíos colgados han vencido y las esperas han acabado.
        await jest.advanceTimersByTimeAsync(10 * 60_000);
        await current().session.syncNow();
      }
    },
    checkInvariants,
    dispose: async () => {
      await close();
      if (database.isOpen) {
        database.close();
      }
    },
  };
  await open();
  return world;
}

/** ¿Es una escritura de las que el servidor rechaza mientras dure `plan_archived`? (la de una comida o un entreno envenenados) */
export function isPoisonedWrite(write: SyncWrite): boolean {
  if (write.entity === 'meal_completion') {
    return write.payload.meal_id === POISONED_MEAL;
  }
  if (write.entity === 'workout') {
    return write.payload.id === POISONED_WORKOUT;
  }
  return write.entity === 'workout_set' && write.payload.workout_log_id === POISONED_WORKOUT;
}

// ---------------------------------------------------------------------------------------------
// Qué hace la persona: una historia de escrituras que tiene sentido (un entreno empieza antes de tener series).
// ---------------------------------------------------------------------------------------------

export type WriteGenerator = { next(): SyncWrite };

export function createWriteGenerator(rng: Rng, world: Pick<ChaosWorld, 'next'>): WriteGenerator {
  const pick = <Item>(items: readonly Item[]): Item =>
    items[Math.floor(rng() * items.length)] as Item;
  const workouts = new Map<string, { state: 'new' | 'active' | 'closed'; startedAt: number }>(
    WORKOUTS.map((id) => [id, { state: 'new', startedAt: 0 }]),
  );
  // Un check-in se responde una sola vez (al enviarlo deja de estar pendiente): cada uno sale como mucho una vez.
  const unsentCheckins = new Set<string>(CHECKINS);

  function workoutWrite(n: number): SyncWrite | null {
    const open = WORKOUTS.filter((id) => workouts.get(id)?.state !== 'closed');
    const id = open.length === 0 ? undefined : pick(open);
    const workout = id === undefined ? undefined : workouts.get(id);
    if (id === undefined || workout === undefined) {
      return null;
    }
    if (workout.state === 'new') {
      workouts.set(id, { state: 'active', startedAt: n });
      return workoutStart(id, n);
    }
    const roll = rng();
    if (roll < 0.55) {
      return setDone(id, pick(EXERCISES), 1 + Math.floor(rng() * 3), 5 + Math.floor(rng() * 8), n);
    }
    if (roll < 0.72) {
      return setUndone(id, pick(EXERCISES), 1 + Math.floor(rng() * 3), n);
    }
    workouts.set(id, { state: 'closed', startedAt: workout.startedAt });
    return roll < 0.92 ? workoutFinish(id, workout.startedAt, n) : workoutDiscard(id, n);
  }

  return {
    next: () => {
      const n = world.next();
      const roll = rng();
      if (roll < 0.4) {
        const meal = pick(MEALS);
        const day = pick(DAYS);
        return rng() < 0.7
          ? mealMark(meal, day, n, rng() < 0.8 ? 'done' : 'skipped')
          : mealUnmark(meal, day, n);
      }
      if (roll < 0.6) {
        return weigh(pick(MEASURE_TYPES), pick(DAYS), 40 + Math.floor(rng() * 800) / 10, n);
      }
      if (roll < 0.66 && unsentCheckins.size > 0) {
        const id = pick([...unsentCheckins]);
        unsentCheckins.delete(id);
        return checkinSubmit(id, n);
      }
      return workoutWrite(n) ?? mealMark(pick(MEALS), pick(DAYS), n);
    },
  };
}
