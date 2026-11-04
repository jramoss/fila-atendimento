/**
 * Níveis de prioridade da triagem, do mais grave para o menos grave.
 * A ordem do array é a precedência: é a mesma do enum priority_level no banco.
 */
export const PRIORITY_LEVELS = [
  'EMERGENCIA',
  'MUITO_URGENTE',
  'URGENTE',
  'POUCO_URGENTE',
  'NAO_URGENTE',
] as const;

export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

/** Rank numérico: menor rank = mais grave. */
export function priorityRank(priority: PriorityLevel): number {
  return PRIORITY_LEVELS.indexOf(priority) + 1;
}

/**
 * Tempo máximo de espera (minutos) na fila médica, por cor de Manchester.
 * Passou desse tempo, o paciente é sinalizado para reavaliação.
 */
export const TEMPO_MAXIMO_MIN: Record<PriorityLevel, number> = {
  EMERGENCIA: 0,
  MUITO_URGENTE: 10,
  URGENTE: 60,
  POUCO_URGENTE: 120,
  NAO_URGENTE: 240,
};
