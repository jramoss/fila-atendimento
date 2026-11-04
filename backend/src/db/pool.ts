import { Pool, PoolClient } from 'pg';

export interface PoolOptions {
  /** Schema usado pela conexão (usado nos testes para isolar os dados). */
  schema?: string;
}

export function createPool(connectionString: string, opts: PoolOptions = {}): Pool {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    ...(opts.schema ? { options: `-c search_path=${opts.schema}` } : {}),
  });
  // Erro em conexão ociosa não deve derrubar o processo.
  pool.on('error', (err) => console.error('[db] erro em conexão ociosa:', err.message));
  return pool;
}

/**
 * Executa `fn` dentro de uma transação. COMMIT se resolver, ROLLBACK se lançar.
 * Eventos de domínio só devem ser publicados DEPOIS do retorno (após o commit).
 */
export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
