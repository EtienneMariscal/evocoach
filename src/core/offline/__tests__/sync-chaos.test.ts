import {
  CHAOS_USER,
  CHECKINS,
  DAYS,
  EXERCISES,
  MEALS,
  POISONED_MEAL,
  POISONED_WORKOUT,
  WEATHER,
  WORKOUTS,
  checkinSubmit,
  createChaosWorld,
  createWriteGenerator,
  deliveryIdOf,
  isPoisonedWrite,
  mealMark,
  mealUnmark,
  setDone,
  snapshotOf,
  weigh,
  workoutFinish,
  workoutStart,
  type ChaosWorld,
  type Weather,
} from '@/testing/chaos-sync';

import { entityKeyOf, parseSyncWrite, type SyncWrite } from '../sync-writes';

/**
 * Tests de caos de la sincronización (T6.11, ADR 0002): la outbox (SQL real), el motor y el emisor REALES contra un servidor de
 * mentira al que se le estropea el tiempo (ver `@/testing/chaos-sync`). La aceptación de la tarea: sin pérdidas ni duplicados, con
 * duplicados (respuestas perdidas), reordenación (fallos en la primera de una clave), cierres de la app a mitad de un envío y
 * errores definitivos. Lo que NO prueba: la red real, SQLCipher ni un móvil.
 */
const [M1, M2] = MEALS;
const [D1, D2] = DAYS;
const [W1] = WORKOUTS;
const [C1, C2] = CHECKINS;
const [E1] = EXERCISES;
const HOUR = 60 * 60_000;

// Cada simulación son ~90 pasos con SQL real; en un equipo lento los 5 s por defecto de Jest se quedarían justos.
jest.setTimeout(30_000);

let world: ChaosWorld | undefined;
beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 11, 9, 9, 0, 0) });
});

afterEach(async () => {
  await world?.dispose();
  world = undefined;
  jest.useRealTimers();
});

async function start(seed = 1): Promise<ChaosWorld> {
  world = await createChaosWorld(seed);
  return world;
}

const failedRows = async (w: ChaosWorld) =>
  (await w.rows()).filter((row) => row.status === 'failed');

describe('duplicados: el servidor recibe lo mismo muchas veces', () => {
  it('si NINGUNA respuesta llega, el servidor recibe cada escritura una y otra vez y el estado es el de una sola entrega', async () => {
    const w = await start();
    w.server.setWeather(WEATHER.deaf);
    await w.write(mealMark(M1, D1, w.next()));
    await w.write(mealUnmark(M1, D1, w.next()));
    await w.write(mealMark(M1, D1, w.next()));
    await w.write(weigh('weight', D1, 72.5, w.next()));
    await w.write(weigh('weight', D1, 72, w.next()));

    for (let round = 0; round < 4; round += 1) {
      await w.advance(10 * 60_000);
      w.sources().online(true);
      await w.flush();
    }
    // El cliente no se enteró de nada: sigue con todo en la cola, y el servidor ya lo tiene varias veces.
    expect((await w.rows()).length).toBe(5);
    expect(w.server.arrivals.length).toBeGreaterThan(5);
    await w.checkInvariants();

    await w.settle();

    expect(await w.rows()).toEqual([]);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
    // Quedó lo ÚLTIMO de cada clave: la comida marcada y el peso corregido.
    expect(w.server.state.meals.get(`${M1}:${D1}`)?.status).toBe('done');
    expect(w.server.state.measurements.get(`weight:${D1}`)?.value).toBe(72);
    await w.checkInvariants();
  });

  it('una escritura cuya respuesta se perdió se reenvía igual (la misma hora) y no cambia nada al llegar otra vez', async () => {
    const w = await start();
    w.server.setWeather(WEATHER.deaf);
    await w.write(mealMark(M2, D2, w.next()));
    await w.advance(10 * 60_000);
    w.sources().online(true);
    await w.flush();

    const ofThatMeal = w.server.arrivals.filter((arrival) => arrival.key.includes(M2));
    expect(ofThatMeal.length).toBeGreaterThan(1);
    expect(new Set(ofThatMeal.map((arrival) => arrival.at)).size).toBe(1);
    expect(w.server.state.meals.size).toBe(1);
  });
});

describe('el envío de un check-in (T7.9)', () => {
  it('con las respuestas perdidas el servidor lo recibe varias veces y queda UN check-in enviado', async () => {
    const w = await start();
    w.server.setWeather(WEATHER.deaf);
    await w.write(checkinSubmit(C1, w.next()));

    for (let round = 0; round < 4; round += 1) {
      await w.advance(10 * 60_000);
      w.sources().online(true);
      await w.flush();
    }
    // El cliente no se enteró: sigue en la cola, y el servidor ya lo recibió más de una vez con la MISMA hora de envío.
    expect((await w.rows()).length).toBe(1);
    const arrivals = w.server.arrivals.filter((arrival) => arrival.key === `checkin:${C1}`);
    expect(arrivals.length).toBeGreaterThan(1);
    expect(new Set(arrivals.map((arrival) => arrival.at)).size).toBe(1);
    await w.checkInvariants();

    await w.settle();

    expect(await w.rows()).toEqual([]);
    expect([...w.server.state.checkins.keys()]).toEqual([C1]);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
    await w.checkInvariants();
  });

  it('si el servidor ya lo tenía (already_submitted) se da por enviado: sale de la cola sin quedarse como error', async () => {
    const w = await start();
    w.server.state.checkins.set(C1, { answers: 99 });
    await w.write(checkinSubmit(C1, w.next()));

    await w.settle();

    expect(await w.rows()).toEqual([]);
    expect(await failedRows(w)).toEqual([]);
    // Gana el primer envío: el del servidor no se toca.
    expect(w.server.state.checkins.get(C1)).toEqual({ answers: 99 });
    await w.checkInvariants();
  });

  it('cerrar la app con el envío en el aire no lo pierde ni lo duplica', async () => {
    const w = await start();
    w.server.setWeather({ ...WEATHER.calm, hang: 1 });
    await w.write(checkinSubmit(C2, w.next()));
    await w.flush();
    expect(await w.peek()).toEqual({ pending: 0, sending: 1, failed: 0 });

    await w.kill();
    w.server.setWeather(WEATHER.calm);
    await w.open();
    await w.flush();

    expect(await w.peek()).toEqual({ pending: 0, sending: 0, failed: 0 });
    expect([...w.server.state.checkins.keys()]).toEqual([C2]);
    await w.checkInvariants();
  });

  it('un check-in rechazado para siempre no frena a lo demás y se queda a la vista', async () => {
    const w = await start();
    // El servidor lo rechaza como inválido (una pregunta obligatoria nueva): definitivo, no se reintenta solo.
    w.server.poisoned.add(C1);
    await w.write(checkinSubmit(C1, w.next()));
    await w.write(mealMark(M1, D1, w.next()));

    await w.settle();

    const failed = await failedRows(w);
    expect(failed.map((row) => row.entityKey)).toEqual([`checkin:${C1}`]);
    expect(w.server.state.meals.size).toBe(1);
    expect(w.server.state.checkins.size).toBe(0);
    await w.checkInvariants();
  });
});

describe('encolar manda enviar', () => {
  it('con el motor ya quieto, una escritura nueva sale sola, sin esperar a ningún otro aviso, y lo siguiente también', async () => {
    const w = await start();
    // El arranque ya miró la cola (vacía) y el motor no tiene nada que esperar.
    await w.flush();
    expect(w.session().engine.getState().phase).toBe('idle');

    await w.write(mealMark(M1, D1, w.next()));
    await w.flush();
    expect(w.server.arrivals).toHaveLength(1);
    expect(await w.peek()).toEqual({ pending: 0, sending: 0, failed: 0 });

    await w.write(weigh('weight', D2, 70.5, w.next()));
    await w.flush();
    expect(w.server.arrivals).toHaveLength(2);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
  });
});

describe('cierre brusco de la app', () => {
  it('con un envío en el aire la fila queda `sending` en el disco y, al abrir otra vez, sale UNA vez y no se pierde', async () => {
    const w = await start();
    w.server.setWeather({ ...WEATHER.calm, hang: 1 });
    await w.write(mealMark(M1, D1, w.next()));
    await w.flush();
    expect(await w.peek()).toEqual({ pending: 0, sending: 1, failed: 0 });

    await w.kill();
    // Nadie la ha recogido: tal como se quedó al morir el proceso.
    expect(await w.peek()).toEqual({ pending: 0, sending: 1, failed: 0 });

    w.server.setWeather(WEATHER.calm);
    await w.open();
    await w.flush();

    expect(await w.peek()).toEqual({ pending: 0, sending: 0, failed: 0 });
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
    await w.checkInvariants();
  });

  it('cerrar la app seis veces seguidas con un envío en el aire no pierde ni duplica nada', async () => {
    const w = await start();
    const writes = [
      mealMark(M1, D1, w.next()),
      weigh('waist', D1, 81.5, w.next()),
      workoutStart(W1, w.next()),
    ];
    w.server.setWeather({ ...WEATHER.calm, hang: 1 });
    for (const write of writes) {
      await w.write(write);
      await w.flush();
      await w.restart();
      await w.flush();
      await w.checkInvariants();
    }
    await w.write(setDone(W1, E1, 1, 8, w.next()));
    for (let kills = 0; kills < 3; kills += 1) {
      await w.restart();
      await w.flush();
    }

    await w.settle();

    expect(await w.rows()).toEqual([]);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
    await w.checkInvariants();
  });

  it('lo que se escribió con la app abierta sobrevive a cerrarla sin red y sale al volver', async () => {
    const w = await start();
    w.server.setWeather(WEATHER.offline);
    await w.write(mealMark(M1, D1, w.next()));
    await w.write(weigh('weight', D1, 71.9, w.next()));
    await w.flush();
    await w.restart();
    await w.flush();
    expect(await w.peek()).toEqual({ pending: 2, sending: 0, failed: 0 });
    expect(w.server.arrivals).toEqual([]);

    w.server.setWeather(WEATHER.calm);
    w.sources().online(true);
    await w.flush();

    expect(await w.rows()).toEqual([]);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
  });
});

describe('reordenación: lo de una misma clave sale en su orden', () => {
  it('un entreno con muchas series, terminado, con el servidor a medias, llega con el alta ANTES que sus series', async () => {
    const w = await start();
    w.server.setWeather(WEATHER.storm);
    const startedAt = w.next();
    await w.write(workoutStart(W1, startedAt));
    for (let index = 1; index <= 3; index += 1) {
      await w.write(setDone(W1, E1, index, 8, w.next()));
      await w.flush();
    }
    await w.write(workoutFinish(W1, startedAt, w.next()));

    await w.settle();

    expect(await w.rows()).toEqual([]);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
    // Si una serie hubiera salido antes que su entreno, el servidor la habría rechazado (`not_found`) y no estaría.
    expect(w.server.state.sets.size).toBe(3);
    expect(w.server.state.workouts.get(W1)?.status).toBe('completed');
    await w.checkInvariants();
  });

  it('marcar y desmarcar la misma comida doce veces con el servidor fallando deja la última y llega en orden', async () => {
    const w = await start();
    w.server.setWeather(WEATHER.storm);
    for (let i = 0; i < 12; i += 1) {
      await w.write(i % 2 === 0 ? mealMark(M1, D1, w.next()) : mealUnmark(M1, D1, w.next()));
      await w.flush();
      if (i % 3 === 0) {
        await w.advance(40_000);
      }
      await w.checkInvariants();
    }

    await w.settle();

    expect(await w.rows()).toEqual([]);
    // La última escritura (la 12.ª) fue un desmarcado.
    expect(w.server.state.meals.size).toBe(0);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
    await w.checkInvariants();
  });
});

describe('errores definitivos', () => {
  it('lo rechazado para siempre no frena a las demás claves; al levantarlo y reintentar, lo bloqueado sale en su orden', async () => {
    const w = await start();
    w.server.poisoned.add(POISONED_MEAL);
    w.server.poisoned.add(POISONED_WORKOUT);
    const poisonedMark = mealMark(POISONED_MEAL, D1, w.next());
    const healthyMark = mealMark(M1, D1, w.next());
    const poisonedUnmark = mealUnmark(POISONED_MEAL, D1, w.next());
    const poisonedStart = workoutStart(POISONED_WORKOUT, w.next());
    const poisonedSet = setDone(POISONED_WORKOUT, E1, 1, 10, w.next());
    const healthyWeight = weigh('weight', D1, 70, w.next());
    const otherMark = mealMark(M2, D1, w.next());
    for (const write of [
      poisonedMark,
      healthyMark,
      poisonedUnmark,
      poisonedStart,
      poisonedSet,
      healthyWeight,
      otherMark,
    ]) {
      await w.write(write);
    }

    await w.settle();

    // Salió todo lo que no depende de lo rechazado, y de lo rechazado queda su primera fila a la vista y lo posterior esperando.
    expect(snapshotOf(w.server.state)).toEqual(w.expected(isPoisonedWrite));
    expect(w.server.state.meals.size).toBe(2);
    const failed = await failedRows(w);
    expect(failed.map((row) => row.entityKey).sort()).toEqual(
      [entityKeyOf(poisonedMark), entityKeyOf(poisonedStart)].sort(),
    );
    expect(failed.every((row) => row.lastError === 'plan_archived')).toBe(true);
    const waiting = (await w.rows()).filter((row) => row.status === 'pending');
    expect(waiting.map((row) => deliveryIdOf(parseSyncWrite(row))).sort()).toEqual(
      [deliveryIdOf(poisonedUnmark), deliveryIdOf(poisonedSet)].sort(),
    );
    // Lo de detrás de una rechazada ni se intentó: la serie y el desmarcado no llegaron al servidor.
    const arrived = new Set(w.server.arrivals.map((arrival) => arrival.id));
    expect(arrived.has(deliveryIdOf(poisonedSet))).toBe(false);
    expect(arrived.has(deliveryIdOf(poisonedUnmark))).toBe(false);

    w.server.poisoned.clear();
    for (const row of failed) {
      await w.session().retry(row.id);
    }
    await w.settle();

    expect(await w.rows()).toEqual([]);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
    expect(w.server.state.sets.size).toBe(1);
    expect(w.server.state.meals.has(`${POISONED_MEAL}:${D1}`)).toBe(false);
    await w.checkInvariants();
  });

  it('descartar la rechazada a mano deja salir lo que esperaba detrás, y lo descartado no se aplica nunca', async () => {
    const w = await start();
    w.server.poisoned.add(POISONED_MEAL);
    const dropped = mealMark(POISONED_MEAL, D1, w.next());
    await w.write(dropped);
    await w.write(mealMark(POISONED_MEAL, D1, w.next(), 'skipped'));
    await w.settle();
    const [failed] = await failedRows(w);
    expect(failed?.lastError).toBe('plan_archived');

    w.server.poisoned.clear();
    w.discarded.add(deliveryIdOf(dropped));
    await w.session().discard(failed?.id ?? '');
    await w.settle();

    expect(await w.rows()).toEqual([]);
    // Quedó la segunda, y la descartada no pisó nada (el servidor solo la vio una vez, cuando la rechazó).
    expect(w.server.state.meals.get(`${POISONED_MEAL}:${D1}`)?.status).toBe('skipped');
    const sightings = w.server.arrivals.filter((arrival) => arrival.id === deliveryIdOf(dropped));
    expect(sightings).toHaveLength(1);
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
  });
});

/** Un paso al azar de la vida de la app: escribir, cambiar el tiempo, dejar pasar horas, cerrarla… */
async function chaosStep(w: ChaosWorld, write: () => SyncWrite): Promise<void> {
  const roll = w.rng();
  if (roll < 0.38) {
    await w.write(write());
  } else if (roll < 0.5) {
    const weathers: readonly Weather[] = [
      WEATHER.calm,
      WEATHER.calm,
      WEATHER.drizzle,
      WEATHER.storm,
      WEATHER.stuck,
      WEATHER.expired,
      WEATHER.offline,
    ];
    const next = weathers[Math.floor(w.rng() * weathers.length)] ?? WEATHER.calm;
    w.server.setWeather(next);
    if (!next.down) {
      w.sources().online(true);
    }
  } else if (roll < 0.64) {
    const waits = [500, 3_000, 40_000, 400_000, HOUR];
    await w.advance(waits[Math.floor(w.rng() * waits.length)] ?? 0);
  } else if (roll < 0.72) {
    // «Sincronizar ahora»: sin esperarlo (si el envío se cuelga, no vuelve hasta que venza).
    w.session()
      .syncNow()
      .catch(() => undefined);
  } else if (roll < 0.78) {
    w.sources().foreground();
  } else if (roll < 0.84) {
    w.sources().renewed(CHAOS_USER);
  } else if (roll < 0.94) {
    await w.restart();
  }
}

const SEEDS = Array.from({ length: 24 }, (_, index) => index + 1);
const STEPS = 90;

describe.each(SEEDS)('simulación de caos, semilla %i', (seed) => {
  it('no pierde ni duplica nada, entrega por clave en orden y no deja que lo rechazado frene al resto', async () => {
    const w = await start(seed);
    // Con la mitad de las semillas el servidor rechaza una comida y un entreno (plan archivado) hasta el final.
    const poisoned = seed % 2 === 0;
    if (poisoned) {
      w.server.poisoned.add(POISONED_MEAL);
      w.server.poisoned.add(POISONED_WORKOUT);
    }
    const generator = createWriteGenerator(w.rng, w);

    for (let step = 0; step < STEPS; step += 1) {
      await chaosStep(w, () => generator.next());
      await w.flush();
      await w.checkInvariants();
    }
    await w.settle();
    await w.checkInvariants();

    // Con buen tiempo llega todo lo que el servidor no rechaza, y lo rechazado se queda a la vista sin frenar lo demás.
    const rows = await w.rows();
    expect(snapshotOf(w.server.state)).toEqual(w.expected(poisoned ? isPoisonedWrite : undefined));
    expect(rows.some((row) => row.status === 'sending')).toBe(false);
    const failed = rows.filter((row) => row.status === 'failed');
    const stuckKeys = new Set(
      w.ledger
        .filter((write) => poisoned && isPoisonedWrite(write) && write.op === 'upsert')
        .map(entityKeyOf),
    );
    expect(failed.map((row) => row.entityKey).sort()).toEqual([...stuckKeys].sort());
    expect(
      rows.every((row) => row.status === 'failed' || isPoisonedWrite(parseSyncWrite(row))),
    ).toBe(true);

    // Se levanta el plan archivado: reintentar lo rechazado (o descartarlo, en las comidas) deja salir lo que esperaba.
    w.server.poisoned.clear();
    for (const row of failed) {
      const write = parseSyncWrite(row);
      if (write.entity === 'meal_completion' && w.rng() < 0.5) {
        w.discarded.add(deliveryIdOf(write));
        await w.session().discard(row.id);
      } else {
        await w.session().retry(row.id);
      }
    }
    await w.settle();
    await w.checkInvariants();

    expect(await w.rows()).toEqual([]);
    expect(await w.peek()).toEqual({ pending: 0, sending: 0, failed: 0 });
    expect(snapshotOf(w.server.state)).toEqual(w.expected());
  });
});
