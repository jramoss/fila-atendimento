import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import type { AddressInfo } from 'net';
import type { Pool } from 'pg';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { EventBus } from '../src/events/bus';
import { createHttpApp } from '../src/http/app';
import { criarSessao } from '../src/http/auth';
import { TicketService } from '../src/services/ticketService';
import { QueueQueries } from '../src/services/queueQueries';
import { CadastroService } from '../src/services/cadastroService';
import { DashboardService } from '../src/services/dashboardService';
import { DiaService } from '../src/services/diaService';
import { OperadorService } from '../src/services/operadorService';
import { conferirSenha, gerarHash } from '../src/auth/senha';

/* Login dos operadores e permissões por perfil, com o app HTTP real e banco de teste. */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

let pool: Pool;
let admin: Pool;
let schema: string;
let server: http.Server;
let base = '';
let medicoId = '';
let dia: DiaService;
const SENHA = 'senha-forte-123';

before(async () => {
  if (!URL) return;
  schema = 'auth_' + crypto.randomBytes(5).toString('hex');
  admin = createPool(URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = createPool(URL, { schema });
  await runMigrations(pool);

  const operadores = new OperadorService(pool);
  const bus = new EventBus();
  const service = new TicketService(pool, bus);
  dia = new DiaService(pool, bus, service);
  const app = createHttpApp({
    service,
    queries: new QueueQueries(pool),
    cadastros: new CadastroService(pool),
    dashboard: new DashboardService(pool),
    dia,
    operadores,
    sessao: criarSessao(pool, { secret: 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres', secure: false, ttlMinutos: 60 }),
    checkDatabase: async () => {
      await pool.query('SELECT 1');
    },
  });
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // um guichê, uma sala, um médico, e os operadores de cada perfil
  await pool.query(`INSERT INTO guiches (code) VALUES ('G-AUTH')`);
  const medico = await pool.query(`INSERT INTO doctors (name, especialidade_id) VALUES ('Dr. Auth Teste', (SELECT id FROM especialidades WHERE codigo = 'CLIN')) RETURNING id`);
  medicoId = medico.rows[0].id;
  await operadores.criar({ usuario: 'admin.teste', nome: 'Admin Teste', papel: 'ADMIN', medicoId: null, senha: SENHA });
  await operadores.criar({ usuario: 'rec.teste', nome: 'Recepção Teste', papel: 'RECEPCAO', medicoId: null, senha: SENHA });
  await operadores.criar({ usuario: 'tri.teste', nome: 'Triagem Teste', papel: 'TRIAGEM', medicoId: null, senha: SENHA });
  await operadores.criar({ usuario: 'med.teste', nome: 'Médico Teste', papel: 'MEDICO', medicoId, senha: SENHA });
});

after(async () => {
  if (!URL) return;
  await new Promise<void>((r) => server.close(() => r()));
  await pool?.end();
  await admin?.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin?.end();
});

/** Cliente simples com cookie de sessão. */
function cliente() {
  let cookie = '';
  return {
    async req(metodo: string, caminho: string, corpo?: unknown) {
      const r = await fetch(base + caminho, {
        method: metodo,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
      });
      const sc = r.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      const texto = await r.text();
      let json: unknown = null;
      try { json = JSON.parse(texto); } catch { /* não é JSON */ }
      return { status: r.status, json };
    },
    async login(usuario: string, senha: string) {
      return this.req('POST', '/api/auth/login', { usuario, senha });
    },
  };
}

test('senha é guardada como hash, não em texto', () => {
  const { salt, hash } = gerarHash('minha-senha-1');
  assert.ok(!hash.includes('minha-senha-1'));
  assert.equal(conferirSenha('minha-senha-1', salt, hash), true);
  assert.equal(conferirSenha('errada-123', salt, hash), false);
});

test('sem login: ações e leituras de operação são recusadas (401)', { skip }, async () => {
  const c = cliente();
  assert.equal((await c.req('GET', '/api/filas')).status, 401);
  assert.equal((await c.req('POST', '/api/recepcao/chamar', { guicheId: '00000000-0000-4000-8000-000000000000' })).status, 401);
  assert.equal((await c.req('GET', '/api/dashboard')).status, 401);
});

test('login: senha errada e usuário inexistente recebem a mesma resposta', { skip }, async () => {
  const c = cliente();
  const a = await c.login('rec.teste', 'errada-123');
  const b = await c.login('nao.existe', 'qualquer-123');
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.deepEqual(a.json, b.json, 'não revela qual campo está errado');
});

test('perfil errado recebe 403 (recepção não acessa o painel do administrador)', { skip }, async () => {
  const c = cliente();
  const r = await c.login('rec.teste', SENHA);
  assert.equal(r.status, 200);
  assert.equal((r.json as { papel: string }).papel, 'RECEPCAO');
  assert.equal((await c.req('GET', '/api/dashboard')).status, 403);
  assert.equal((await c.req('GET', '/api/medico/atual')).status, 403, 'recepção não age como médico');
  // mas a recepção chama normalmente e a ação fica registrada com o nome do login
  await dia.iniciar('teste').catch(() => undefined); // o totem só emite com o dia aberto
  const emitido = await cliente().req('POST', '/api/tickets');
  assert.equal(emitido.status, 201);
  const chamado = await c.req('POST', '/api/recepcao/chamar', { guicheId: (await pool.query(`SELECT id FROM guiches WHERE code='G-AUTH'`)).rows[0].id });
  assert.equal(chamado.status, 200);
  const ev = await pool.query(`SELECT actor FROM ticket_events WHERE to_status = 'EM_RECEPCAO' ORDER BY id DESC LIMIT 1`);
  assert.equal(ev.rows[0].actor, 'rec.teste', 'o histórico registra o operador logado');
});

test('médico só age sobre o próprio atendimento; o médico vem do login', { skip }, async () => {
  const c = cliente();
  assert.equal((await c.login('med.teste', SENHA)).status, 200);
  const atual = await c.req('GET', '/api/medico/atual');
  assert.equal(atual.status, 200);
  assert.equal((atual.json as { ticket: unknown }).ticket, null);
  // não há como escolher outro médico: a ação usa o médico da sessão
  const vazio = await c.req('POST', '/api/medico/chamar', { medicoId: '00000000-0000-4000-8000-000000000000' });
  assert.equal(vazio.status, 200, 'o corpo com outro médico é ignorado');
});

test('administrador gerencia operadores; o último admin ativo não pode sair', { skip }, async () => {
  const c = cliente();
  assert.equal((await c.login('admin.teste', SENHA)).status, 200);
  const lista = await c.req('GET', '/api/operadores');
  assert.equal(lista.status, 200);
  const admins = (lista.json as { itens: Array<{ id: string; usuario: string; papel: string }> }).itens.filter(
    (o) => o.papel === 'ADMIN',
  );
  assert.equal(admins.length, 1);
  const r = await c.req('PATCH', `/api/operadores/${admins[0].id}`, { ativo: false });
  assert.equal(r.status, 409, 'não pode desativar o último administrador');
  assert.equal((await c.req('GET', '/api/dashboard')).status, 200);
});

test('operador desativado perde o acesso na hora', { skip }, async () => {
  const admin = cliente();
  await admin.login('admin.teste', SENHA);
  const lista = (await admin.req('GET', '/api/operadores')).json as { itens: Array<{ id: string; usuario: string }> };
  const tri = lista.itens.find((o) => o.usuario === 'tri.teste')!;

  const triagem = cliente();
  assert.equal((await triagem.login('tri.teste', SENHA)).status, 200);
  assert.equal((await triagem.req('GET', '/api/filas')).status, 200);

  await admin.req('PATCH', `/api/operadores/${tri.id}`, { ativo: false });
  assert.equal((await triagem.req('GET', '/api/filas')).status, 401, 'sessão antiga deixou de valer');
  assert.equal((await triagem.login('tri.teste', SENHA)).status, 401, 'não entra mais');
});

test('logout encerra a sessão', { skip }, async () => {
  const c = cliente();
  await c.login('admin.teste', SENHA);
  assert.equal((await c.req('GET', '/api/auth/eu')).status, 200);
  await c.req('POST', '/api/auth/logout');
  assert.equal((await c.req('GET', '/api/auth/eu')).status, 401);
});

test('totem só emite senha com o dia de atendimento aberto; não exige login', { skip }, async () => {
  if (!(await dia.estaAberto())) await dia.iniciar('teste');
  await dia.encerrar('teste');
  const fechado = await cliente().req('POST', '/api/tickets');
  assert.equal(fechado.status, 409, 'dia encerrado: o totem não emite');
  await dia.iniciar('teste');
  assert.equal((await cliente().req('POST', '/api/tickets')).status, 201, 'dia aberto: emite sem login');
});
