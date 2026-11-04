import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import type { AddressInfo } from 'net';
import type { Pool } from 'pg';
import { io as conectar, Socket } from 'socket.io-client';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { EventBus } from '../src/events/bus';
import { attachRealtime, Realtime } from '../src/realtime/socket';
import { QueueQueries } from '../src/services/queueQueries';
import { TicketService } from '../src/services/ticketService';

/*
 * Alerta de emergência de ponta a ponta: a triagem vermelha tem de chegar a um cliente de
 * tempo real conectado (como a TV e os painéis) pelo evento `alerta_emergencia`.
 */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

let pool: Pool;
let admin: Pool;
let schema: string;
let server: http.Server;
let tempoReal: Realtime;
let bus: EventBus;
let base = '';

before(async () => {
  if (!URL) return;
  schema = 'alerta_' + crypto.randomBytes(5).toString('hex');
  admin = createPool(URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = createPool(URL, { schema });
  await runMigrations(pool);

  bus = new EventBus();
  const queries = new QueueQueries(pool);
  server = http.createServer();
  tempoReal = attachRealtime(server, bus, queries, { corsOrigin: '*', debounceMs: 10 });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (!URL) return;
  await tempoReal?.close();
  await new Promise<void>((r) => server.close(() => r()));
  await pool?.end();
  await admin?.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin?.end();
});

test('triagem vermelha chega à TV (cliente de tempo real) pelo alerta_emergencia', { skip }, async () => {
  const service = new TicketService(pool, bus);
  const guiche = (await pool.query(`INSERT INTO guiches (code) VALUES ('ALR1') RETURNING id`)).rows[0].id;

  // cliente que se comporta como a TV
  const tv: Socket = conectar(base, { path: '/socket.io', transports: ['websocket'] });
  const recebido = new Promise<{ ticket: string }>((resolve, reject) => {
    const limite = setTimeout(() => reject(new Error('alerta_emergencia não chegou à TV')), 4000);
    tv.on('alerta_emergencia', (d: { ticket: string }) => {
      clearTimeout(limite);
      resolve(d);
    });
  });
  await new Promise<void>((resolve, reject) => {
    tv.on('connect', () => resolve());
    tv.on('connect_error', reject);
  });

  const t = await service.issue('totem');
  await service.callReception(guiche, 'rec');
  await service.registerPatient(t.id, { cpf: '52998224725', name: 'Paciente Alerta' }, 'rec');
  await service.callTriage('enf');
  await service.finishTriage(t.id, 'EMERGENCIA', 'enf');

  const alerta = await recebido;
  assert.equal(alerta.ticket, t.label, 'o alerta traz a senha vermelha');
  tv.close();
});
