import { PriorityLevel, priorityRank } from './priority';

/** Campos necessários para decidir a posição de um paciente na fila médica. */
export interface MedicalQueueItem {
  number: number;
  priority: PriorityLevel;
  preferencial?: boolean;
  medicalQueueEnteredAt: Date;
}

/**
 * Regra da fila médica (mesma ordem que a consulta SQL usa):
 *   1º prioridade: maior gravidade tem precedência absoluta;
 *   2º entrada na fila médica: quem entrou antes é atendido primeiro dentro da mesma prioridade;
 *   3º número do ticket: desempate determinístico se os timestamps forem idênticos.
 */
export function compareMedicalQueue(a: MedicalQueueItem, b: MedicalQueueItem): number {
  return (
    priorityRank(a.priority) - priorityRank(b.priority) ||
    Number(!!b.preferencial) - Number(!!a.preferencial) ||
    a.medicalQueueEnteredAt.getTime() - b.medicalQueueEnteredAt.getTime() ||
    a.number - b.number
  );
}

export function sortMedicalQueue<T extends MedicalQueueItem>(items: readonly T[]): T[] {
  return [...items].sort(compareMedicalQueue);
}
