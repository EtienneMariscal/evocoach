import type { Database } from '@/core/supabase/database.types';

import { TABLES, accountDataSchema, accountFiles, csv, photoName } from '../files';

type Table = Exclude<keyof Database['public']['Tables'], 'app_config'>;

const data = (tables: Record<string, Record<string, unknown>[]>) =>
  accountDataSchema.parse({
    version: 1,
    generated_at: '2026-12-27T10:00:00.123+00:00',
    account: { email: 'persona@evocoach.test' },
    tables,
  });
const read = (files: ReturnType<typeof accountFiles>, name: string) => {
  const file = files.find((candidate) => candidate.name === name);
  // La marca de UTF-8 cuenta: sin ella Excel estropea las tildes.
  return file && new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.data);
};

describe('csv', () => {
  it('va con la marca de UTF-8, punto y coma y una fila por línea', () => {
    expect(
      csv([
        { id: 'a', note: null },
        { id: 'b', note: 'José' },
      ]),
    ).toBe('\uFEFFid;note\r\na;\r\nb;José\r\n');
  });

  it('un decimal va con coma: con punto, una hoja en español lo leería como una fecha', () => {
    expect(csv([{ n: 7.5, negative: -1.25, integer: 1000, yes: true }])).toBe(
      '\uFEFFn;negative;integer;yes\r\n7,5;-1,25;1000;true\r\n',
    );
  });

  it.each([
    ['con ; dentro', '"con ; dentro"'],
    ['dice "hola" y "adiós"', '"dice ""hola"" y ""adiós"""'],
    ['dos\nlíneas', '"dos\nlíneas"'],
    ['dos\rlíneas', '"dos\rlíneas"'],
    ['7.5', '7.5'],
  ])('«%s» no rompe la fila', (value, cell) => {
    expect(csv([{ value }])).toBe(`\uFEFFvalue\r\n${cell}\r\n`);
  });

  it.each(['=1+1', '+34', '-1', '@SUMA(A1)', '\tx'])('«%s» no se ejecuta como fórmula', (value) => {
    expect(csv([{ value }])).toBe(`\uFEFFvalue\r\n'${value}\r\n`);
  });

  it('una fórmula con comillas o que empieza por un salto tampoco', () => {
    expect(csv([{ value: '=A("x";1)' }])).toBe(`\uFEFFvalue\r\n"'=A(""x"";1)"\r\n`);
    expect(csv([{ value: '\r=1' }])).toBe(`\uFEFFvalue\r\n"'\r=1"\r\n`);
  });

  it('lo que lleva otras cosas dentro sale como JSON', () => {
    expect(csv([{ value: { min: 1 } }, { value: [1, 2] }])).toBe(
      '\uFEFFvalue\r\n"{""min"":1}"\r\n[1,2]\r\n',
    );
  });

  it('si a una fila le falta una columna, queda vacía y las demás no se mueven', () => {
    expect(csv([{ a: 1 }, { b: 2, a: 3 }])).toBe('\uFEFFa;b\r\n1;\r\n3;2\r\n');
  });
});

describe('accountFiles', () => {
  const client = data({
    tabla_nueva: [{ id: 1 }],
    body_measurements: [{ value: 70.5 }, { value: 71 }],
    checkins: [],
  });

  it('un LÉEME, todo en JSON y un CSV por cada tabla con algo, por orden alfabético', () => {
    const files = accountFiles(client);
    expect(files.map((file) => file.name)).toEqual([
      'LEEME.txt',
      'datos.json',
      'csv/peso-y-medidas.csv',
      'csv/tabla_nueva.csv',
    ]);
    expect(JSON.parse(read(files, 'datos.json') ?? '')).toEqual(client);
    expect(read(files, 'csv/peso-y-medidas.csv')).toBe('\uFEFFvalue\r\n70,5\r\n71\r\n');
  });

  it('el LÉEME dice qué hay, de cuándo es y que lleva datos de salud', () => {
    const readme = read(accountFiles(client), 'LEEME.txt') ?? '';
    expect(readme.startsWith('\uFEFFTUS DATOS EN EVOCOACH\r\nCopia del 27/12/2026\r\n')).toBe(true);
    expect(readme).toContain('Aquí hay datos personales, y pueden ser de salud');
    expect(readme).toContain('\r\ncsv/peso-y-medidas.csv: Peso y medidas (2)\r\n');
    expect(readme).toContain('\r\ncsv/tabla_nueva.csv: tabla_nueva (1)\r\n');
    expect(readme).not.toContain('check-ins');
    expect(readme).toContain('fotos de progreso van en otros archivos');
    expect(readme).not.toContain('clientes');
  });

  it('al profesional le dice por qué no están los datos de sus clientes', () => {
    const readme = read(accountFiles(data({ foods: [] })), 'LEEME.txt') ?? '';
    expect(readme).toContain('Los datos y los planes de tus clientes no están aquí');
    expect(readme).not.toContain('fotos de progreso');
  });

  it('todas las tablas de la base tienen un nombre en español, y ninguno se repite', () => {
    // Si no compila: hay una tabla nueva. Ponle nombre en `TABLES`.
    const names: Record<Table, true> = {
      access_logs: true,
      body_measurements: true,
      checkin_answers: true,
      checkin_questions: true,
      checkin_templates: true,
      checkins: true,
      client_activity: true,
      client_links: true,
      client_profiles: true,
      consents: true,
      data_exports: true,
      deletion_requests: true,
      diet_meal_items: true,
      diet_meals: true,
      exercises: true,
      food_portions: true,
      foods: true,
      invitations: true,
      meal_completions: true,
      notification_preferences: true,
      notifications: true,
      plan_days: true,
      plans: true,
      professional_profiles: true,
      profiles: true,
      progress_photos: true,
      push_tokens: true,
      reminders: true,
      routine_exercises: true,
      workout_logs: true,
      workout_set_logs: true,
    };
    expect(Object.keys(TABLES).sort()).toEqual(Object.keys(names).sort());
    const files = Object.values(TABLES).map(({ file }) => file);
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) {
      expect(file).toMatch(/^[a-z-]+$/);
    }
  });
});

describe('photoName', () => {
  const photo = { id: 'f1', path: 'x', localDate: '2026-12-01', stored: true };

  it.each([
    ['front', 'fotos/2026-12-01-frente-f1.jpg'],
    ['side', 'fotos/2026-12-01-lado-f1.jpg'],
    ['back', 'fotos/2026-12-01-espalda-f1.jpg'],
    ['otra', 'fotos/2026-12-01-otra-f1.jpg'],
  ])('%s → %s', (pose, name) => {
    expect(photoName({ ...photo, pose })).toBe(name);
  });
});
