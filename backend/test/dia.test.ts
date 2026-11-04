import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { EventBus } from '../src/events/bus';
import { TicketService } from '../src/services/ticketService';
import { DiaService } from '../src/services/diaService';
import { ConflictError } from '../src/domain/errors';

/* Início e fim do dia de atendimento, em schema próprio. Sem TEST_DATABASE_URL, são ignorados. */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

let pool: Pool;
let admin: Pool;
let schema: string;

before(async () => {
  if (!URL) return;
  schema = 'dia_' + crypto.randomBytes(5).toString('hex');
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

test('fim do dia cancela esperas, finaliza o que está em curso, mantém o histórico e permite reabrir', { skip }, async () => {
  const bus = new EventBus();
  const service = new TicketService(pool, bus);
  const dia = new DiaService(pool, bus, service);
  const guiche = (await pool.query(`INSERT INTO guiches (code) VALUES ('DIA1') RETURNING id`)).rows[0].id;
  const clin = (await pool.query(`SELECT id FROM especialidades WHERE codigo = 'CLIN'`)).rows[0].id;
  const medico = (await pool.query(`INSERT INTO doctors (name, especialidade_id) VALUES ('Dr. Dia', $1) RETURNING id`, [clin])).rows[0].id;

  assert.equal((await dia.atual()).aberto, false, 'começa fechado');
  await dia.iniciar('admin');
  assert.equal((await dia.atual()).aberto, true);
  await assert.rejects(dia.iniciar('admin'), ConflictError, 'não abre dois dias ao mesmo tempo');

  // t1 segue até o consultório e fica em atendimento; t2 fica chamada no guichê; t3 espera na recepção
  const t1 = await service.issue('totem');
  const t2 = await service.issue('totem');
  const t3 = await service.issue('totem');
  assert.equal((await service.callReception(guiche, 'rec'))?.id, t1.id);
  await service.registerPatient(t1.id, { cpf: '52998224725', name: 'Paciente Dia' }, 'rec');
  await service.callTriage('enf');
  await service.finishTriage(t1.id, 'URGENTE', 'enf', clin);
  await service.callNextMedical(medico, 'med');
  assert.equal((await service.callReception(guiche, 'rec'))?.id, t2.id);

  const resumo = await dia.encerrar('admin');
  assert.deepEqual(resumo, { cancelados: 2, finalizados: 1 });

  const status = async (id: string) => (await pool.query(`SELECT status FROM tickets WHERE id = $1`, [id])).rows[0].status;
  assert.equal(await status(t1.id), 'FINALIZADO', 'atendimento em curso é finalizado');
  assert.equal(await status(t2.id), 'CANCELADO', 'senha chamada no guichê é cancelada');
  assert.equal(await status(t3.id), 'CANCELADO', 'senha em espera é cancelada');

  // nada apagado: cada senha continua com seu histórico, incluindo o encerramento
  const historico = await pool.query(`SELECT to_status FROM ticket_events WHERE ticket_id = $1 ORDER BY id`, [t3.id]);
  assert.ok(historico.rows.length >= 2, 'o histórico da senha foi preservado');
  assert.equal(historico.rows.at(-1).to_status, 'CANCELADO');
  const tickets = (await pool.query(`SELECT count(*)::int AS n FROM tickets`)).rows[0].n;
  assert.equal(tickets, 3, 'nenhuma senha foi apagada');

  assert.equal((await dia.atual()).aberto, false, 'o dia fica fechado depois do encerramento');
  await assert.rejects(dia.encerrar('admin'), ConflictError, 'não encerra dia que já está fechado');

  // o dia pode ser aberto de novo: as esperas anteriores não voltam
  await dia.iniciar('admin');
  const pendentes = (await pool.query(
    `SELECT count(*)::int AS n FROM tickets WHERE status NOT IN ('FINALIZADO', 'CANCELADO')`,
  )).rows[0].n;
  assert.equal(pendentes, 0, 'o novo dia começa sem filas');
});
