/** Estados do atendimento. Espelham o enum ticket_status do banco. */
export const TICKET_STATUS = [
  'AGUARDANDO_RECEPCAO',
  'EM_RECEPCAO',
  'AGUARDANDO_TRIAGEM',
  'EM_TRIAGEM',
  'AGUARDANDO_MEDICO',
  'EM_ATENDIMENTO',
  'FINALIZADO',
  'CANCELADO',
  'AGUARDANDO_EMERGENCIA',
  'EM_EMERGENCIA',
] as const;

export type TicketStatus = (typeof TICKET_STATUS)[number];

/** Transições permitidas. Qualquer outra é rejeitada pelo domínio, antes de chegar ao banco. */
const TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  AGUARDANDO_RECEPCAO: ['EM_RECEPCAO', 'CANCELADO'],
  // Volta para AGUARDANDO_RECEPCAO quando o paciente não se apresenta ao chamado.
  EM_RECEPCAO: ['AGUARDANDO_TRIAGEM', 'AGUARDANDO_RECEPCAO', 'CANCELADO'],
  AGUARDANDO_TRIAGEM: ['EM_TRIAGEM', 'CANCELADO'],
  // Vermelho (emergência) não vai para a fila comum: sai para a sala de emergência
  EM_TRIAGEM: ['AGUARDANDO_MEDICO', 'AGUARDANDO_EMERGENCIA', 'AGUARDANDO_TRIAGEM', 'CANCELADO'],
  AGUARDANDO_EMERGENCIA: ['EM_EMERGENCIA', 'CANCELADO'],
  EM_EMERGENCIA: ['FINALIZADO'],
  AGUARDANDO_MEDICO: ['EM_ATENDIMENTO', 'CANCELADO'],
  EM_ATENDIMENTO: ['FINALIZADO'],
  FINALIZADO: [],
  CANCELADO: [],
};

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: TicketStatus,
    readonly to: TicketStatus,
  ) {
    super(`Transição inválida: ${from} → ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TicketStatus, to: TicketStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}
