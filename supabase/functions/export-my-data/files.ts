// Lo que lleva cada .zip de la exportación: del JSON de `export_my_data` y de las fotos a archivos con su nombre.
import { z } from 'zod';

import type { ZipEntry } from './zip.ts';

const rowSchema = z.record(z.string(), z.unknown());

/** Lo que devuelve `export_my_data` (migración 040): `tables` lleva las filas de la persona, por nombre de tabla. */
export const accountDataSchema = z.object({
  version: z.literal(1),
  generated_at: z.string(),
  account: rowSchema,
  tables: z.record(z.string(), z.array(rowSchema)),
});

export type AccountData = z.infer<typeof accountDataSchema>;

export interface ExportedPhoto {
  id: string;
  path: string;
  localDate: string;
  pose: string;
  /** Falso si a la foto ya no le queda archivo. */
  stored: boolean;
}

/** El nombre de cada tabla para una persona: el de su archivo y lo que es. Una sin nombre aquí sale con el suyo. */
export const TABLES: Record<string, { file: string; title: string }> = {
  profiles: { file: 'perfil', title: 'Tu perfil' },
  client_profiles: { file: 'perfil-de-cliente', title: 'Tu ficha de cliente' },
  professional_profiles: { file: 'perfil-profesional', title: 'Tu perfil profesional' },
  client_links: { file: 'vinculos', title: 'Vínculos entre cliente y profesional' },
  invitations: { file: 'invitaciones', title: 'Invitaciones que has creado' },
  consents: { file: 'consentimientos', title: 'Lo que has aceptado o retirado' },
  access_logs: { file: 'accesos-a-tus-datos', title: 'Quién ha visto tus datos' },
  body_measurements: { file: 'peso-y-medidas', title: 'Peso y medidas' },
  meal_completions: { file: 'comidas', title: 'Comidas marcadas' },
  workout_logs: { file: 'entrenos', title: 'Entrenos' },
  workout_set_logs: { file: 'series', title: 'Series de los entrenos' },
  progress_photos: { file: 'fotos', title: 'Fotos de progreso (los datos, no las imágenes)' },
  checkins: { file: 'check-ins', title: 'Check-ins' },
  checkin_answers: { file: 'respuestas-de-check-ins', title: 'Respuestas de los check-ins' },
  client_activity: { file: 'actividad', title: 'Resumen de tu actividad' },
  plans: { file: 'planes', title: 'Planes' },
  plan_days: { file: 'dias-de-los-planes', title: 'Días de los planes' },
  diet_meals: { file: 'comidas-de-los-planes', title: 'Comidas de los planes' },
  diet_meal_items: { file: 'alimentos-de-los-planes', title: 'Alimentos de los planes' },
  routine_exercises: { file: 'ejercicios-de-los-planes', title: 'Ejercicios de los planes' },
  foods: { file: 'alimentos-propios', title: 'Alimentos que has creado' },
  food_portions: { file: 'raciones', title: 'Raciones de esos alimentos' },
  exercises: { file: 'ejercicios-propios', title: 'Ejercicios que has creado' },
  checkin_templates: { file: 'cuestionarios', title: 'Cuestionarios que has creado' },
  checkin_questions: {
    file: 'preguntas-de-cuestionarios',
    title: 'Preguntas de esos cuestionarios',
  },
  notifications: { file: 'avisos', title: 'Avisos que te hemos enviado' },
  notification_preferences: { file: 'preferencias-de-avisos', title: 'Preferencias de avisos' },
  reminders: { file: 'recordatorios', title: 'Recordatorios' },
  push_tokens: { file: 'dispositivos', title: 'Dispositivos que reciben avisos' },
  deletion_requests: {
    file: 'borrado-de-la-cuenta',
    title: 'Veces que has pedido borrar la cuenta',
  },
  data_exports: { file: 'copias-de-datos', title: 'Copias de datos que has pedido' },
};

const POSES: Record<string, string> = { front: 'frente', side: 'lado', back: 'espalda' };

function cell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    // Con punto, una hoja de cálculo en español leería 7.5 como el 7 de mayo.
    return String(value).replace('.', ',');
  }
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    // Un texto que empieza así se ejecutaría como una fórmula, y algunos los ha escrito otra persona.
    text = `'${text}`;
  }
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Para abrirlo con una hoja de cálculo en español: con la marca que le dice que es UTF-8, `;` entre columnas y coma decimal. */
export function csv(rows: readonly Record<string, unknown>[]): string {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const lines = [columns, ...rows.map((row) => columns.map((column) => row[column]))];
  return `\uFEFF${lines.map((line) => `${line.map(cell).join(';')}\r\n`).join('')}`;
}

function readme(
  data: AccountData,
  tables: { path: string; title: string; rows: number }[],
): string {
  const lines = [
    'TUS DATOS EN EVOCOACH',
    `Copia del ${data.generated_at.slice(0, 10).split('-').reverse().join('/')}`,
    '',
    'Aquí hay datos personales, y pueden ser de salud: guarda esta copia en un sitio seguro y no la compartas.',
    '',
    'datos.json: todo, en un formato que otros programas pueden leer.',
    'csv: lo mismo por tablas, para abrirlo con una hoja de cálculo.',
    '',
    ...tables.map(({ path, title, rows }) => `${path}: ${title} (${rows})`),
    '',
    ...('foods' in data.tables
      ? [
          'Los datos y los planes de tus clientes no están aquí: cada cliente puede pedir los suyos desde su cuenta.',
        ]
      : [
          'Las imágenes de tus fotos de progreso van en otros archivos. Si falta alguna, es que ya no la teníamos guardada.',
        ]),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** El primer archivo: los datos. */
export function accountFiles(data: AccountData): ZipEntry[] {
  const encode = (name: string, text: string): ZipEntry => ({
    name,
    data: new TextEncoder().encode(text),
  });
  const tables = Object.entries(data.tables)
    .filter(([, rows]) => rows.length > 0)
    .map(([table, rows]) => ({
      path: `csv/${TABLES[table]?.file ?? table}.csv`,
      title: TABLES[table]?.title ?? table,
      rows,
    }))
    .sort((a, b) => a.path.localeCompare(b.path, 'es'));
  return [
    encode(
      'LEEME.txt',
      readme(
        data,
        tables.map((table) => ({ ...table, rows: table.rows.length })),
      ),
    ),
    encode('datos.json', JSON.stringify(data, null, 2)),
    ...tables.map(({ path, rows }) => encode(path, csv(rows))),
  ];
}

/** El nombre de una foto en su archivo: por día y pose. El id evita que dos del mismo día se pisen. */
export function photoName({ localDate, pose, id }: ExportedPhoto): string {
  return `fotos/${localDate}-${POSES[pose] ?? pose}-${id}.jpg`;
}
