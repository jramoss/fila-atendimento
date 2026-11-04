import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { OperadorService } from '../src/services/operadorService';

/* Pausa do operador: entrar, sair e a regra do banco para o motivo. Em schema próprio. */
const URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = URL ? false : 'defina TEST_DATABASE_URL para rodar os testes de integração';

let pool: Pool;
let admin: Pool;
let schema: string;

before(async () => {
  if (!URL) return;
  schema = 'pausa_' + crypto.randomBytes(5).toString('hex');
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

test('operador entra em pausa com motivo, troca o motivo e retoma', { skip }, async () => {
  const operadores = new OperadorService(pool);
  const op = await operadores.criar({ usuario: 'pausa.teste', nome: 'Pausa Teste', papel: 'RECEPCAO', medicoId: null, senha: 'senha-forte-123' });

  assert.equal((await operadores.sessaoAtual(op.id))!.pausado, false, 'começa disponível');

  const pausado = await operadores.pausar(op.id, 'ALMOCO');
  assert.equal(pausado.pausado, true);
  assert.equal(pausado.motivoPausa, 'ALMOCO');
  assert.ok(pausado.pausadoEm, 'guarda desde quando está em pausa');

  // trocar o motivo mantém o início da pausa
  const trocado = await operadores.pausar(op.id, 'REUNIAO');
  assert.equal(trocado.motivoPausa, 'REUNIAO');
  assert.equal(trocado.pausadoEm, pausado.pausadoEm, 'o início da pausa não muda');

  const retomado = await operadores.retomar(op.id);
  assert.equal(retomado.pausado, false);
  assert.equal(retomado.motivoPausa, null);
  assert.equal(retomado.pausadoEm, null);
});

test('o banco recusa motivo de pausa fora da lista', { skip }, async () => {
  const operadores = new OperadorService(pool);
  const op = await operadores.criar({ usuario: 'pausa.banco', nome: 'Banco Teste', papel: 'TRIAGEM', medicoId: null, senha: 'senha-forte-123' });
  await assert.rejects(
    pool.query(`UPDATE operadores SET pausado_em = now(), motivo_pausa = 'FÉRIAS' WHERE id = $1`, [op.id]),
    /operadores_pausa_coerente/,
  );
});
