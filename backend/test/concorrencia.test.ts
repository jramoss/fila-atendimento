import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { EventBus } from '../src/events/bus';
import { TicketService } from '../src/services/ticketService';
import { ConflictError } from '../src/domain/errors';

/*
 * Testes de concorrência e de retorno à fila, em schema próprio.
 * Sem TEST_DATABASE_URL (ou DATABASE_URL) os testes são ignorados.
 */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

let pool: Pool;
let admin: Pool;
let schema: string;
let service: TicketService;
let guiche = '';

before(async () => {
  if (!URL) return;
  schema = 'conc_' + crypto.randomBytes(5).toString('hex');
  admin = createPool(URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = createPool(URL, { schema });
  await runMigrations(pool);
  guiche = (await pool.query(`INSERT INTO guiches (code) VALUES ('C1') RETURNING id`)).rows[0].id;
  service = new TicketService(pool, new EventBus());
});

after(async () => {
  if (!URL) return;
  await pool?.end();
  await admin?.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin?.end();
});

const cpfOf = (i: number) => ['52998224725', '11144477735', '98765432100', '16899535009'][i];

test('duas chamadas simultâneas do mesmo guichê: só uma abre um ticket', { skip }, async () => {
  await service.issue('totem');
  await service.issue('totem');

  const results = await Promise.allSettled([
    service.callReception(guiche, 'op-a'),
    service.callReception(guiche, 'op-b'),
  ]);

  const ok = results.filter((r) => r.status === 'fulfilled' && r.value !== null);
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 1, 'exatamente uma chamada deve abrir um ticket');
  assert.equal(rejected.length, 1, 'a outra deve ser recusada');
  assert.ok((rejected[0] as PromiseRejectedResult).reason instanceof ConflictError);

  const abertos = await pool.query(
    `SELECT count(*)::int AS n FROM tickets WHERE guiche_id = $1 AND status = 'EM_RECEPCAO'`,
    [guiche],
  );
  assert.equal(abertos.rows[0].n, 1, 'o guichê tem no máximo um ticket aberto');
});

test('paciente devolvido pela triagem volta para a fila na mesma posição', { skip }, async () => {
  // Pega o ticket aberto no guichê, cadastra e envia para a triagem
  const aberto = (await pool.query(
    `SELECT id, number FROM tickets WHERE guiche_id = $1 AND status = 'EM_RECEPCAO'`,
    [guiche],
  )).rows[0];
  await service.registerPatient(aberto.id, { cpf: cpfOf(0), name: 'Paciente Um' }, 'rec');

  const chamado = await service.callTriage('enf');
  assert.equal(chamado?.id, aberto.id);
  assert.equal(chamado?.status, 'EM_TRIAGEM');

  const devolvido = await service.returnToTriage(aberto.id, 'enf');
  assert.equal(devolvido.status, 'AGUARDANDO_TRIAGEM');
  assert.equal(devolvido.number, aberto.number);

  // continua sendo o primeiro da triagem (ordem de cadastro preservada)
  const de_novo = await service.callTriage('enf');
  assert.equal(de_novo?.id, aberto.id);
});

test('um guichê que acabou de liberar pode chamar outro paciente', { skip }, async () => {
  const outro = await service.callReception(guiche, 'op-a');
  assert.ok(outro, 'há ticket na fila de recepção e o guichê está livre');
});
