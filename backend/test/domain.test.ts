import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTransition, canTransition, InvalidTransitionError } from '../src/domain/status';
import { compareMedicalQueue, sortMedicalQueue, MedicalQueueItem } from '../src/domain/ordering';
import { PRIORITY_LEVELS, priorityRank } from '../src/domain/priority';
import { isValidCpf, normalizeCpf } from '../src/domain/cpf';

const item = (number: number, priority: MedicalQueueItem['priority'], entered: string): MedicalQueueItem => ({
  number,
  priority,
  medicalQueueEnteredAt: new Date(entered),
});

test('fluxo principal do paciente é permitido, na ordem certa', () => {
  const fluxo = [
    'AGUARDANDO_RECEPCAO',
    'EM_RECEPCAO',
    'AGUARDANDO_TRIAGEM',
    'EM_TRIAGEM',
    'AGUARDANDO_MEDICO',
    'EM_ATENDIMENTO',
    'FINALIZADO',
  ] as const;
  for (let i = 0; i < fluxo.length - 1; i++) {
    assert.equal(canTransition(fluxo[i], fluxo[i + 1]), true, `${fluxo[i]} → ${fluxo[i + 1]}`);
  }
});

test('transições que pulam etapas são recusadas', () => {
  assert.equal(canTransition('AGUARDANDO_RECEPCAO', 'AGUARDANDO_MEDICO'), false);
  assert.equal(canTransition('AGUARDANDO_TRIAGEM', 'EM_ATENDIMENTO'), false);
  assert.throws(() => assertTransition('AGUARDANDO_TRIAGEM', 'FINALIZADO'), InvalidTransitionError);
});

test('estados finais não saem', () => {
  assert.equal(canTransition('FINALIZADO', 'EM_ATENDIMENTO'), false);
  assert.equal(canTransition('CANCELADO', 'AGUARDANDO_RECEPCAO'), false);
});

test('paciente não atendido na recepção volta para a fila', () => {
  assert.equal(canTransition('EM_RECEPCAO', 'AGUARDANDO_RECEPCAO'), true);
});

test('prioridades têm rank 1 (mais grave) a 5', () => {
  assert.deepEqual(
    PRIORITY_LEVELS.map((p) => priorityRank(p)),
    [1, 2, 3, 4, 5],
  );
});

test('fila médica: gravidade tem precedência absoluta, mesmo que chegou depois', () => {
  const fila = sortMedicalQueue([
    item(101, 'NAO_URGENTE', '2026-11-03T10:00:00Z'),
    item(102, 'EMERGENCIA', '2026-11-03T10:30:00Z'),
  ]);
  assert.deepEqual(
    fila.map((i) => i.number),
    [102, 101],
  );
});

test('fila médica: dentro da mesma prioridade, quem entrou antes é atendido primeiro', () => {
  const fila = sortMedicalQueue([
    item(205, 'URGENTE', '2026-11-03T10:20:00Z'),
    item(201, 'URGENTE', '2026-11-03T10:05:00Z'),
    item(203, 'URGENTE', '2026-11-03T10:12:00Z'),
  ]);
  assert.deepEqual(
    fila.map((i) => i.number),
    [201, 203, 205],
  );
});

test('fila médica: empate total de horário é resolvido pelo número do ticket', () => {
  const t = '2026-11-03T10:00:00Z';
  const fila = sortMedicalQueue([item(104, 'URGENTE', t), item(102, 'URGENTE', t)]);
  assert.deepEqual(
    fila.map((i) => i.number),
    [102, 104],
  );
  assert.ok(compareMedicalQueue(item(102, 'URGENTE', t), item(104, 'URGENTE', t)) < 0);
});

test('CPF válido é aceito e CPF com dígito errado é recusado', () => {
  assert.equal(isValidCpf('529.982.247-25'), true);
  assert.equal(isValidCpf('52998224725'), true);
  assert.equal(isValidCpf('52998224726'), false);
  assert.equal(isValidCpf('11111111111'), false);
  assert.equal(isValidCpf('123'), false);
  assert.equal(normalizeCpf('529.982.247-25'), '52998224725');
});
