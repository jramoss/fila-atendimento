import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { EventBus } from '../src/events/bus';
import { TicketService } from '../src/services/ticketService';
import { DashboardService } from '../src/services/dashboardService';

/* Indicadores do painel gerencial contra um cenário conhecido, em schema próprio. */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

let pool: Pool;
let admin: Pool;
let schema: string;

before(async () => {
  if (!URL) return;
  schema = 'dash_' + crypto.randomBytes(5).toString('hex');
  admin = createPool(URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = createPool(URL, { schema });
  await runMigrations(pool);
});

after(async () => {
  if (!URL) return;
  await pool?.end();
  await admin?.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin?.end();
});

test('painel: contagens de filas, do dia e prioridades refletem o cenário', { skip }, async () => {
  const service = new TicketService(pool, new EventBus());
  const dash = new DashboardService(pool);
  const guiche = (await pool.query(`INSERT INTO guiches (code) VALUES ('D1') RETURNING id`)).rows[0].id;
  const medico = (await pool.query(`INSERT INTO doctors (name, especialidade_id) VALUES ('Dr. Dash', (SELECT id FROM especialidades WHERE codigo = 'CLIN')) RETURNING id`)).rows[0].id;

  // 3 senhas emitidas
  const a = await service.issue('totem');
  const b = await service.issue('totem');
  await service.issue('totem');

  // 'a' vai até o médico e é finalizada; 'b' fica no guichê; a 3ª continua na recepção
  await service.callReception(guiche, 'rec');
  await service.registerPatient(a.id, { cpf: '52998224725', name: 'Paciente A' }, 'rec');
  const triA = await service.callTriage('enf');
  const clin = (await pool.query("SELECT id FROM especialidades WHERE codigo = 'CLIN'")).rows[0].id;
  await service.finishTriage(triA!.id, 'URGENTE', 'enf', clin);
  const medA = await service.callNextMedical(medico, 'med');
  await service.finishAttendance(medA!.id, 'med');

  // 'b' fica chamada no guichê (EM_RECEPCAO)
  await service.callReception(guiche, 'rec').catch(() => null);
  void b;

  const r = await dash.resumo();
  const porStatus = Object.fromEntries(r.filas.map((f) => [f.status, f.total]));

  assert.equal(r.hoje.emitidos, 3);
  assert.equal(r.hoje.finalizados, 1);
  assert.equal(r.hoje.cancelados, 0);
  assert.equal(porStatus['AGUARDANDO_RECEPCAO'], 1, 'a 3ª senha segue na recepção');
  assert.equal(porStatus['EM_RECEPCAO'], 1, 'uma senha está no guichê');
  assert.equal(r.recursos.guichesAtivos, 1);
  assert.equal(r.recursos.guichesOcupados, 1);
  assert.equal(r.recursos.medicosAtivos, 1);
  assert.equal(r.chamadasHoje.recepcao, 2);
  assert.equal(r.chamadasHoje.triagem, 1);
  assert.equal(r.chamadasHoje.medico, 1);
  assert.ok(r.tempos.duracaoAtendimentoMin !== null && r.tempos.duracaoAtendimentoMin >= 0);
  assert.deepEqual(r.prioridadesNaFilaMedica, [], 'fila médica vazia depois do atendimento');
  assert.deepEqual(r.atendimentosEmCurso, []);
});

test('painel: não traz nome de paciente nem CPF', { skip }, async () => {
  const r = await new DashboardService(pool).resumo();
  const texto = JSON.stringify(r);
  assert.ok(!texto.includes('Paciente A'));
  assert.ok(!texto.includes('52998224725'));
});
