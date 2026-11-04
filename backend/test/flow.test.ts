import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { EventBus, DomainEvent } from '../src/events/bus';
import { QueueQueries } from '../src/services/queueQueries';
import { TicketService, TicketView } from '../src/services/ticketService';
import { ConflictError, ValidationError } from '../src/domain/errors';

/*
 * Teste de integração do fluxo completo contra um PostgreSQL real.
 * Usa TEST_DATABASE_URL (ou DATABASE_URL) e um schema temporário por execução.
 * Sem a variável, os testes são ignorados.
 */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
let CLIN_ID = '';
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

// CPFs válidos para os testes
const CPF = {
  ana: '52998224725',
  bruno: '11144477735',
  carla: '52998224725', // mesmo CPF de Ana, usado para testar duplicidade ativa
  diego: '98765432100',
};

let pool: Pool;
let schema: string;
let admin: Pool;
let service: TicketService;
let queries: QueueQueries;
let bus: EventBus;
const events: DomainEvent[] = [];
let guiche1 = '';
let guiche2 = '';
let doctorA = '';
let doctorB = '';

const cpfOk = (cpf: string) => ({ cpf, name: 'Paciente Teste', birthDate: '1980-05-10', phone: null });

before(async () => {
  if (!URL) return;
  schema = 'fila_' + crypto.randomBytes(5).toString('hex');
  admin = createPool(URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = createPool(URL, { schema });
  await runMigrations(pool);
  CLIN_ID = (await pool.query("SELECT id FROM especialidades WHERE codigo = 'CLIN'")).rows[0].id;

  guiche1 = (await pool.query(`INSERT INTO guiches (code) VALUES ('1') RETURNING id`)).rows[0].id;
  guiche2 = (await pool.query(`INSERT INTO guiches (code) VALUES ('2') RETURNING id`)).rows[0].id;
  doctorA = (await pool.query(`INSERT INTO doctors (name, especialidade_id) VALUES ('Dra. Ana', (SELECT id FROM especialidades WHERE codigo = 'CLIN')) RETURNING id`)).rows[0].id;
  doctorB = (await pool.query(`INSERT INTO doctors (name, especialidade_id) VALUES ('Dr. Bruno', (SELECT id FROM especialidades WHERE codigo = 'CLIN')) RETURNING id`)).rows[0].id;

  bus = new EventBus();
  bus.subscribe((e) => events.push(e));
  service = new TicketService(pool, bus);
  queries = new QueueQueries(pool);
});

after(async () => {
  if (!URL) return;
  await pool?.end();
  await admin?.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin?.end();
});

const numbers = (items: TicketView[]) => items.map((t) => t.number);

test('fluxo completo: totem, recepção, triagem, fila médica e atendimento', { skip }, async () => {
  // Totem emite em ordem sequencial
  const t101 = await service.issue('totem');
  const t102 = await service.issue('totem');
  const t103 = await service.issue('totem');
  const t104 = await service.issue('totem');
  assert.deepEqual([t101.label, t102.label, t103.label, t104.label], ['T-101', 'T-102', 'T-103', 'T-104']);
  assert.equal(t101.status, 'AGUARDANDO_RECEPCAO');

  // Recepção chama pela ordem e cadastra no MESMO ticket
  const chamado1 = await service.callReception(guiche1, 'rec1');
  assert.equal(chamado1?.number, 101);
  assert.equal(chamado1?.status, 'EM_RECEPCAO');
  const reg101 = await service.registerPatient(t101.id, cpfOk(CPF.ana), 'rec1');
  assert.equal(reg101.number, 101, 'o número do ticket não muda no cadastro');
  assert.equal(reg101.status, 'AGUARDANDO_TRIAGEM');
  assert.ok(reg101.patientId);

  const chamado2 = await service.callReception(guiche2, 'rec2');
  assert.equal(chamado2?.number, 102);
  await service.registerPatient(chamado2!.id, cpfOk(CPF.bruno), 'rec2');

  // Guichê 1 com paciente chamado não chama outro antes de cadastrar
  const t103chamado = await service.callReception(guiche1, 'rec1');
  assert.equal(t103chamado?.number, 103);
  await assert.rejects(service.callReception(guiche1, 'rec1'), ConflictError);
  await service.registerPatient(t103chamado!.id, cpfOk(CPF.diego), 'rec1');

  // Triagem: ordem de chegada na recepção (registered_at)
  const tr1 = await service.callTriage('enf1');
  assert.equal(tr1?.number, 101, 'triagem chama pela ordem de cadastro na recepção');
  const med101 = await service.finishTriage(tr1!.id, 'NAO_URGENTE', 'enf1', CLIN_ID);
  assert.equal(med101.status, 'AGUARDANDO_MEDICO');
  assert.equal(med101.priority, 'NAO_URGENTE');
  assert.ok(med101.medicalQueueEnteredAt);

  const tr2 = await service.callTriage('enf1');
  assert.equal(tr2?.number, 102);
  // vermelho: sai da fila comum e vai para a sala de emergência
  await service.finishTriage(tr2!.id, 'EMERGENCIA', 'enf1');
  assert.equal((await service.getEvents(tr2!.id)).at(-1)?.to_status, 'AGUARDANDO_EMERGENCIA');

  const tr3 = await service.callTriage('enf1');
  assert.equal(tr3?.number, 103);
  await service.finishTriage(tr3!.id, 'URGENTE', 'enf1', CLIN_ID);

  // Fila médica: gravidade primeiro (103 é URGENTE, à frente de 101 NAO_URGENTE)
  assert.deepEqual(numbers(await queries.medicalQueue()), [103, 101]);
  // 102 (vermelho) está na sala de emergência, fora da fila comum
  assert.deepEqual((await queries.snapshot()).filas.emergencia.itens.map((t) => t.number), [102]);
});

test('empate de prioridade: quem entrou antes na fila médica vai primeiro', { skip }, async () => {
  // T-104 entra depois de T-103 com a mesma prioridade URGENTE
  await service.callReception(guiche2, 'rec2');
  const t104 = (await pool.query("SELECT id FROM tickets WHERE number = 104")).rows[0];
  await service.registerPatient(t104.id, cpfOk('16899535009'), 'rec2');
  const tr = await service.callTriage('enf1');
  assert.equal(tr?.number, 104);
  await service.finishTriage(tr!.id, 'URGENTE', 'enf1', CLIN_ID);

  assert.deepEqual(numbers(await queries.medicalQueue()), [103, 104, 101]);
});

test('dois médicos chamando ao mesmo tempo não recebem o mesmo paciente', { skip }, async () => {
  const [a, b] = await Promise.all([
    service.callNextMedical(doctorA, 'med-a'),
    service.callNextMedical(doctorB, 'med-b'),
  ]);
  assert.ok(a && b, 'os dois médicos devem receber um paciente');
  assert.notEqual(a.id, b.id);
  assert.deepEqual([a.number, b.number].sort((x, y) => x - y), [103, 104]);
  assert.equal(a.status, 'EM_ATENDIMENTO');
});

test('um médico só atende um paciente por vez; a fila restante segue a regra', { skip }, async () => {
  // cada médico já está com um paciente (da chamada simultânea): nova chamada é recusada
  await assert.rejects(service.callNextMedical(doctorA, 'med-a'), ConflictError);
  await assert.rejects(service.callNextMedical(doctorB, 'med-b'), ConflictError);
  // o que sobrou na fila comum: só 101 (NAO_URGENTE)
  assert.deepEqual(numbers(await queries.medicalQueue()), [101]);
});

test('finalizar atendimento e historico de transições', { skip }, async () => {
  // o paciente em atendimento com a médica A (103 ou 104: ambos URGENTE, mesmo histórico)
  const emCurso = (await pool.query("SELECT id FROM tickets WHERE status = 'EM_ATENDIMENTO' AND doctor_id = $1", [doctorA])).rows[0];
  const t102 = emCurso;
  const fin = await service.finishAttendance(t102.id, 'med-a');
  assert.equal(fin.status, 'FINALIZADO');
  assert.ok(fin.finishedAt);

  const historico = await service.getEvents(t102.id);
  assert.deepEqual(
    historico.map((h) => h.to_status),
    [
      'AGUARDANDO_RECEPCAO',
      'EM_RECEPCAO',
      'AGUARDANDO_TRIAGEM',
      'EM_TRIAGEM',
      'AGUARDANDO_MEDICO',
      'EM_ATENDIMENTO',
      'FINALIZADO',
    ],
  );
});

test('transição inválida vira conflito (409), não erro interno', { skip }, async () => {
  const t105 = await service.issue('totem');
  await assert.rejects(service.finishAttendance(t105.id, 'med-a'), ConflictError);
});

test('CPF de paciente com atendimento ativo não pode ser vinculado a outro ticket', { skip }, async () => {
  // T-105 é o próximo da recepção (foi emitido antes do T-106)
  await service.issue('totem');
  const chamado = await service.callReception(guiche1, 'rec1');
  assert.equal(chamado?.number, 105);
  // CPF da Ana já está em atendimento (ticket 101 ativo)
  await assert.rejects(service.registerPatient(chamado!.id, cpfOk(CPF.carla), 'rec1'), ConflictError);
});

test('paciente que não se apresenta volta à fila de recepção e libera o guichê', { skip }, async () => {
  // T-105 ainda está em EM_RECEPCAO no guichê 1 (o cadastro anterior foi recusado)
  const t105 = (await pool.query("SELECT id FROM tickets WHERE number = 105")).rows[0];
  const back = await service.returnToReception(t105.id, 'rec1');
  assert.equal(back.status, 'AGUARDANDO_RECEPCAO');
  assert.equal(back.guicheId, guiche1, "guichê que atendeu fica registrado (histórico)");
  assert.equal(back.number, 105, 'o número original é mantido');
  // o guichê 1 voltou a poder chamar
  const again = await service.callReception(guiche1, 'rec1');
  assert.ok(again, 'guichê liberado');
});

test('CPF inválido é recusado antes de tocar no banco', { skip }, async () => {
  await assert.rejects(service.registerPatient((await service.issue('totem')).id, cpfOk('12345678900'), 'rec'), ValidationError);
});

test('eventos de tempo real: chamadas de TV e mudanças de estado são publicadas', { skip }, async () => {
  const chamadas = events.filter((e) => e.type === 'ticket.called');
  assert.ok(chamadas.some((e) => e.type === 'ticket.called' && e.sala === 'RECEPCAO' && e.guiche === '1'));
  assert.ok(chamadas.some((e) => e.type === 'ticket.called' && e.sala === 'TRIAGEM'));
  // 2 chamadas médicas bem-sucedidas (102 e 103, simultâneas); as tentativas recusadas não publicam evento
  const medicas = chamadas.filter((e) => e.type === 'ticket.called' && e.sala === 'MEDICO');
  assert.equal(medicas.length, 2);
  assert.ok(medicas.every((e) => e.type === 'ticket.called' && e.medico), 'chamadas médicas informam o médico');
  assert.ok(events.some((e) => e.type === 'ticket.status_changed' && e.to === 'AGUARDANDO_MEDICO'));
});

test('snapshot das filas traz totais e itens na ordem de atendimento', { skip }, async () => {
  const snap = await queries.snapshot();
  assert.equal(snap.filas.medica.total, snap.filas.medica.itens.length);
  assert.deepEqual(
    snap.filas.medica.itens.map((t) => t.priority),
    snap.filas.medica.itens.map((t) => t.priority).slice().sort((a, b) => {
      const order = ['EMERGENCIA', 'MUITO_URGENTE', 'URGENTE', 'POUCO_URGENTE', 'NAO_URGENTE'];
      return order.indexOf(a!) - order.indexOf(b!);
    }),
  );
});
