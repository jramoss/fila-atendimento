import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { EventBus } from '../src/events/bus';
import { CadastroService } from '../src/services/cadastroService';
import { TicketService } from '../src/services/ticketService';
import { ConflictError, NotFoundError } from '../src/domain/errors';
import { guicheCriacao, salaAtualizacao, salaCriacao, guicheAtualizacao } from '../src/http/validation';

/*
 * Cadastro de guichês e salas contra um PostgreSQL real, em schema próprio.
 * Sem TEST_DATABASE_URL (ou DATABASE_URL) os testes de banco são ignorados.
 */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
let CLIN_ID = '';
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

let pool: Pool;
let admin: Pool;
let schema: string;
let cadastros: CadastroService;
let tickets: TicketService;

before(async () => {
  if (!URL) return;
  schema = 'cad_' + crypto.randomBytes(5).toString('hex');
  admin = createPool(URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = createPool(URL, { schema });
  await runMigrations(pool);
  CLIN_ID = (await pool.query("SELECT id FROM especialidades WHERE codigo = 'CLIN'")).rows[0].id;
  cadastros = new CadastroService(pool);
  tickets = new TicketService(pool, new EventBus());
});

after(async () => {
  if (!URL) return;
  await pool?.end();
  await admin?.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin?.end();
});

test('validação: código sem espaço/símbolo e nome obrigatório', () => {
  assert.equal(guicheCriacao.safeParse({ codigo: '1', nome: 'Guichê 1' }).success, true);
  assert.equal(guicheCriacao.safeParse({ codigo: '1' }).success, false, 'nome é obrigatório também no guichê');
  const normalizado = guicheCriacao.parse({ codigo: 'a3', nome: 'Guichê A3' });
  assert.equal(normalizado.codigo, 'A3', 'código sempre em maiúsculas');
  assert.equal(guicheCriacao.safeParse({ codigo: 'A 3' }).success, false);
  assert.equal(guicheCriacao.safeParse({ codigo: '' }).success, false);
  assert.equal(salaCriacao.safeParse({ codigo: 'C-01', nome: 'Consultório 1', tipo: 'CONSULTORIO' }).success, true);
  assert.equal(salaCriacao.safeParse({ codigo: 'C-01', nome: 'X', tipo: 'LABORATORIO' }).success, false);
  assert.equal(guicheAtualizacao.safeParse({}).success, false, 'atualização vazia é recusada');
  assert.equal(salaAtualizacao.safeParse({ ativo: false }).success, true);
});

test('guichê: cria, lista e edita código e nome', { skip }, async () => {
  const g = await cadastros.criarGuiche({ codigo: 'G1', nome: 'Guichê principal' });
  assert.equal(g.codigo, 'G1');
  assert.equal(g.ativo, true);

  const editado = await cadastros.atualizarGuiche(g.id, { codigo: 'G2', nome: 'Guichê 2' });
  assert.equal(editado.codigo, 'G2');
  assert.equal(editado.nome, 'Guichê 2');

  const lista = await cadastros.listarGuiches();
  assert.ok(lista.some((x) => x.id === g.id && x.codigo === 'G2'));
});

test('código de guichê repetido vira conflito (409)', { skip }, async () => {
  await cadastros.criarGuiche({ codigo: 'DUP', nome: 'Guichê teste' });
  await assert.rejects(cadastros.criarGuiche({ codigo: 'DUP', nome: 'outro' }), ConflictError);
});

test('guichê que está atendendo um paciente não pode ser desativado', { skip }, async () => {
  const g = await cadastros.criarGuiche({ codigo: 'OCUPADO', nome: 'Guichê teste' });
  await tickets.issue('totem');
  const chamado = await tickets.callReception(g.id, 'rec');
  assert.ok(chamado, 'há ticket na fila');
  await assert.rejects(cadastros.atualizarGuiche(g.id, { ativo: false }), ConflictError);

  // depois de encerrar o cadastro do paciente (volta à fila), o guichê pode ser desativado
  await tickets.returnToReception(chamado!.id, 'rec');
  const desativado = await cadastros.atualizarGuiche(g.id, { ativo: false });
  assert.equal(desativado.ativo, false);
});

test('guichê inexistente retorna 404', { skip }, async () => {
  await assert.rejects(
    cadastros.atualizarGuiche('00000000-0000-4000-8000-000000000000', { nome: 'x' }),
    NotFoundError,
  );
});

test('sala: cria, edita tipo e desativa; código repetido vira conflito', { skip }, async () => {
  const s = await cadastros.criarSala({ codigo: 'C-01', nome: 'Consultório 1', tipo: 'CONSULTORIO' });
  assert.equal(s.tipo, 'CONSULTORIO');
  assert.equal(s.ativo, true);

  const editada = await cadastros.atualizarSala(s.id, { tipo: 'TRIAGEM', ativo: false });
  assert.equal(editada.tipo, 'TRIAGEM');
  assert.equal(editada.ativo, false);

  await assert.rejects(cadastros.criarSala({ codigo: 'C-01', nome: 'Outra', tipo: 'OUTRA' }), ConflictError);
  assert.equal((await cadastros.listarSalas()).length, 1);
});

test('médico: cadastra com sala, edita e remove da sala', { skip }, async () => {
  const sala = await cadastros.criarSala({ codigo: 'CONS-A', nome: 'Consultório A', tipo: 'CONSULTORIO' });
  const m = await cadastros.criarMedico({ nome: 'Dra. Ana Souza', crm: '12345-SP', salaId: sala.id });
  assert.equal(m.salaNome, 'Consultório A');
  assert.equal(m.ativo, true);

  const semSala = await cadastros.atualizarMedico(m.id, { salaId: null });
  assert.equal(semSala.salaId, null);
  const deNovo = await cadastros.atualizarMedico(m.id, { salaId: sala.id, nome: 'Dra. Ana S.' });
  assert.equal(deNovo.salaNome, 'Consultório A');
  assert.equal(deNovo.nome, 'Dra. Ana S.');
});

test('médico: CRM repetido e sala desativada são recusados', { skip }, async () => {
  await cadastros.criarMedico({ nome: 'Dr. Bruno Lima', crm: 'CRM-DUP' });
  await assert.rejects(cadastros.criarMedico({ nome: 'Dr. Outro', crm: 'CRM-DUP' }), ConflictError);

  const inativa = await cadastros.criarSala({ codigo: 'INATIVA', nome: 'Sala fechada', tipo: 'OUTRA', ativo: false });
  await assert.rejects(cadastros.criarMedico({ nome: 'Dr. Carlos', salaId: inativa.id }), ConflictError);
  await assert.rejects(
    cadastros.criarMedico({ nome: 'Dr. Carlos', salaId: '00000000-0000-4000-8000-000000000000' }),
    NotFoundError,
  );
});

test('chamada médica leva o nome da sala do médico', { skip }, async () => {
  const sala = await cadastros.criarSala({ codigo: 'CONS-B', nome: 'Consultório B', tipo: 'CONSULTORIO' });
  const med = await cadastros.criarMedico({ nome: 'Dr. Diego Melo', salaId: sala.id });

  const bus = new EventBus();
  const eventos: { local?: string; medico?: string }[] = [];
  bus.subscribe((e) => {
    if (e.type === 'ticket.called' && e.sala === 'MEDICO') eventos.push(e);
  });
  const com = new TicketService(pool, bus);

  // paciente pronto para a fila médica
  const t = await com.issue('totem');
  const g = await cadastros.criarGuiche({ codigo: 'MED-TESTE', nome: 'Guichê teste' });
  const chamado = await com.callReception(g.id, 'rec');
  await com.registerPatient(chamado!.id, { cpf: '52998224725', name: 'Paciente Médico' }, 'rec');
  const tri = await com.callTriage('enf');
  await com.finishTriage(tri!.id, 'URGENTE', 'enf', CLIN_ID);
  assert.ok(t);

  const atendido = await com.callNextMedical(med.id, 'med');
  assert.equal(atendido?.id, tri!.id);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].local, 'Consultório B');
  assert.equal(eventos[0].medico, 'Dr. Diego Melo');
});

test('remoção: só cadastro desativado e sem histórico pode sair', { skip }, async () => {
  // ativo não remove
  const ativo = await cadastros.criarGuiche({ codigo: 'REM-A', nome: 'Guichê ativo' });
  await assert.rejects(cadastros.removerGuiche(ativo.id), ConflictError);

  // desativado e sem histórico remove
  const livre = await cadastros.criarGuiche({ codigo: 'REM-B', nome: 'Guichê livre' });
  await cadastros.atualizarGuiche(livre.id, { ativo: false });
  await cadastros.removerGuiche(livre.id);
  assert.ok(!(await cadastros.listarGuiches()).some((g) => g.id === livre.id));

  // desativado mas com histórico de atendimento: mantido
  const com = await cadastros.criarGuiche({ codigo: 'REM-C', nome: 'Guichê com histórico' });
  await tickets.issue('totem');
  const chamado = await tickets.callReception(com.id, 'rec');
  await tickets.returnToReception(chamado!.id, 'rec'); // senha volta à fila, mas o histórico permanece
  await cadastros.atualizarGuiche(com.id, { ativo: false });
  // com histórico, a remoção arquiva: sai das listas, mas as senhas continuam no banco
  const arquivado = await cadastros.removerGuiche(com.id);
  assert.equal(arquivado.arquivado, true, 'com histórico, arquiva em vez de apagar');
  assert.ok(!(await cadastros.listarGuiches()).some((g) => g.id === com.id), 'sai das listas');
  const senhas = (await pool.query(`SELECT count(*)::int AS n FROM tickets WHERE guiche_id = $1`, [com.id])).rows[0].n;
  assert.ok(senhas > 0, 'o histórico de atendimentos continua no banco');
});

test('remoção de sala: não sai se houver médico ligado', { skip }, async () => {
  const sala = await cadastros.criarSala({ codigo: 'REM-S1', nome: 'Sala com médico', tipo: 'CONSULTORIO' });
  await cadastros.criarMedico({ nome: 'Dr. Remoção', crm: 'REM-CRM-1', salaId: sala.id });
  await cadastros.atualizarSala(sala.id, { ativo: false });
  // sala com médico ligado: arquiva (sai das listas; o médico continua apontando para ela)
  const arquivada = await cadastros.removerSala(sala.id);
  assert.equal(arquivada.arquivado, true);
  assert.ok(!(await cadastros.listarSalas()).some((s) => s.id === sala.id), 'sala arquivada sai das listas');

  const vazia = await cadastros.criarSala({ codigo: 'REM-S2', nome: 'Sala vazia', tipo: 'OUTRA' });
  await cadastros.atualizarSala(vazia.id, { ativo: false });
  await cadastros.removerSala(vazia.id);
  assert.ok(!(await cadastros.listarSalas()).some((s) => s.id === vazia.id));
});

test('remoção de médico: só desativado e sem vínculos', { skip }, async () => {
  const m = await cadastros.criarMedico({ nome: 'Dr. Excluível', crm: 'DEL-CRM-1' });
  await assert.rejects(cadastros.removerMedico(m.id), ConflictError, 'ativo não remove');
  await cadastros.atualizarMedico(m.id, { ativo: false });
  await cadastros.removerMedico(m.id);
  assert.ok(!(await cadastros.listarMedicos()).some((x) => x.id === m.id));
});
