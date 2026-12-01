// Genera `src/core/supabase/database.types.ts` desde el esquema de la base de datos LOCAL (`npx supabase start`).
//
// Uso:  npm run db:types
//
// El fichero se commitea y NO se edita a mano (CLAUDE.md). El job `db-check` del CI vuelve a generarlo tras `supabase db reset` y
// falla si difiere de lo commiteado: cambiar el esquema sin regenerar los tipos rompe el CI.
//
// Solo se incluye el esquema `public` (el único que expone la API) y se normalizan los saltos de línea a LF para que el resultado
// sea el mismo en Windows y en Linux.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const OUT = 'src/core/supabase/database.types.ts';
const BANNER = [
  '// Generado con `npm run db:types` a partir del esquema local (supabase/migrations).',
  '// NO editar a mano: se regenera tras cada migración y el CI comprueba que está al día.',
  '',
].join('\n');

// Una sola cadena con `shell`: en Windows `npx` es un .cmd que no se puede lanzar sin shell.
const result = spawnSync('npx supabase gen types typescript --local --schema public', {
  encoding: 'utf8',
  shell: true,
  maxBuffer: 64 * 1024 * 1024,
});

if (result.status !== 0 || !result.stdout.trim()) {
  process.stderr.write(result.stderr || 'supabase gen types no devolvió nada\n');
  process.stderr.write('¿Está en marcha la base local? Prueba `npx supabase start`.\n');
  process.exit(result.status || 1);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, BANNER + result.stdout.replace(/\r\n/g, '\n'));
process.stdout.write(`Escrito ${OUT}\n`);
