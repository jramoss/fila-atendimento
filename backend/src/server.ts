import http from 'http';
import { loadEnv } from './config/env';
import { createPool } from './db/pool';
import { runMigrations } from './db/migrate';
import { EventBus } from './events/bus';
import { createHttpApp } from './http/app';
import { attachRealtime } from './realtime/socket';
import { QueueQueries } from './services/queueQueries';
import { TicketService } from './services/ticketService';
import { CadastroService } from './services/cadastroService';
import { DashboardService } from './services/dashboardService';
import { DiaService } from './services/diaService';
import { OperadorService } from './services/operadorService';
import { criarSessao } from './http/auth';

async function main(): Promise<void> {
  const env = loadEnv();
  const pool = createPool(env.DATABASE_URL);

  if (env.RUN_MIGRATIONS) {
    const applied = await runMigrations(pool);
    if (applied.length) console.info(`[db] migrações aplicadas: ${applied.join(', ')}`);
  }

  // Composição das dependências: barramento -> serviços -> HTTP e tempo real.
  const bus = new EventBus();
  const service = new TicketService(pool, bus);
  const queries = new QueueQueries(pool);
  const cadastros = new CadastroService(pool);
  const operadores = new OperadorService(pool);
  await operadores.garantirAdministrador(env.ADMIN_USUARIO, env.ADMIN_SENHA);

  const app = createHttpApp({
    service,
    queries,
    cadastros,
    dashboard: new DashboardService(pool),
    dia: new DiaService(pool, bus, service),
    operadores,
    sessao: criarSessao(pool, {
      secret: env.SESSION_SECRET,
      secure: env.COOKIE_SECURE,
      ttlMinutos: env.SESSION_TTL_MINUTES,
    }),
    checkDatabase: async () => {
      await pool.query('SELECT 1');
    },
  });

  const server = http.createServer(app);
  const realtime = attachRealtime(server, bus, queries, {
    corsOrigin: env.CORS_ORIGIN,
    debounceMs: env.SNAPSHOT_DEBOUNCE_MS,
  });

  server.listen(env.PORT, () => {
    console.info(`[http] API e tempo real em http://localhost:${env.PORT}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[app] ${signal} recebido, encerrando...`);
    // Limite para não ficar preso se alguma conexão não fechar.
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    realtime
      .close()
      .then(() => new Promise<void>((resolve) => server.close(() => resolve())))
      .then(() => pool.end())
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[fatal] falha ao iniciar:', err);
  process.exit(1);
});
