import { loadEnv } from '../config/env';
import { createPool } from './pool';
import { runMigrations } from './migrate';

/** Uso: npm run migrate  (aplica as migrações pendentes e sai). */
async function main(): Promise<void> {
  const env = loadEnv();
  const pool = createPool(env.DATABASE_URL);
  try {
    const applied = await runMigrations(pool);
    console.info(
      applied.length ? `Migrações aplicadas: ${applied.join(', ')}` : 'Banco já está atualizado.',
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
