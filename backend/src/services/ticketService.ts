import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../db/pool';
import { EventBus, DomainEvent } from '../events/bus';
import { isValidCpf, normalizeCpf } from '../domain/cpf';
import { PriorityLevel } from '../domain/priority';
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors';
import { assertTransition, InvalidTransitionError, TicketStatus } from '../domain/status';
import {
  findDoctorById,
  findTicketById,
  guicheHasOpenCall,
  hasActiveTicketForPatient,
  insertEvent,
  insertTicket,
  listEvents,
  findOpenMedicalTicket,
  findOpenReceptionTicket,
  lockGuicheById,
  lockNextEmergency,
  lockNextMedical,
  lockNextReception,
  lockNextTriage,
  lockTicketById,
  TicketRow,
  UpdatableColumn,
  updateTicketStatus,
  upsertPatient,
} from '../repositories/ticketRepository';

/** Visão do ticket para a API e para os painéis. */
export interface TicketView {
  id: string;
  number: number;
  label: string;
  status: TicketStatus;
  priority: PriorityLevel | null;
  patientId: string | null;
  guicheId: string | null;
  doctorId: string | null;
  especialidadeId: string | null;
  preferencial: boolean;
  version: number;
  issuedAt: Date;
  registeredAt: Date | null;
  medicalQueueEnteredAt: Date | null;
  medicalCalledAt: Date | null;
  finishedAt: Date | null;
}

export interface PatientInput {
  cpf: string;
  name: string;
  birthDate?: string | null;
  phone?: string | null;
}

export const ticketLabel = (number: number): string => `T-${number}`;

export function toView(row: TicketRow): TicketView {
  return {
    id: row.id,
    number: row.number,
    label: ticketLabel(row.number),
    status: row.status,
    priority: row.priority,
    patientId: row.patient_id,
    guicheId: row.guiche_id,
    doctorId: row.doctor_id,
    especialidadeId: row.especialidade_id,
    preferencial: row.preferencial,
    version: row.version,
    issuedAt: row.issued_at,
    registeredAt: row.registered_at,
    medicalQueueEnteredAt: row.medical_queue_entered_at,
    medicalCalledAt: row.medical_called_at,
    finishedAt: row.finished_at,
  };
}

/**
 * Casos de uso do fluxo do paciente.
 * Padrão de cada operação:
 *   1) abre transação e trava a(s) linha(s) envolvidas;
 *   2) valida a transição no domínio (assertTransition) e grava o novo estado + evento de auditoria;
 *   3) faz COMMIT;
 *   4) só então publica os eventos no barramento (tempo real).
 */
/** Dados de um paciente já cadastrado, para preencher o formulário da recepção. */
export interface PacienteView {
  cpf: string;
  nome: string;
  /** AAAA-MM-DD, como o servidor espera */
  dataNascimento: string | null;
  telefone: string | null;
}

export class TicketService {
  constructor(
    private readonly pool: Pool,
    private readonly bus: EventBus,
  ) {}

  /** Totem: retira um ticket sequencial (AGUARDANDO_RECEPCAO). */
  /** Totem: senha geral ou preferencial (idoso, gestante, lactante, PCD, autista). */
  async issue(actor: string, preferencial = false): Promise<TicketView> {
    const { value, events } = await this.tx(async (client, pending) => {
      const row = await insertTicket(client, preferencial);
      await insertEvent(client, { ticketId: row.id, from: null, to: row.status, actor });
      pending.push({ type: 'ticket.issued', ticketId: row.id, label: ticketLabel(row.number), at: row.issued_at });
      return row;
    });
    this.publish(events);
    return toView(value);
  }

  /** Recepção: chama o próximo ticket para um guichê (AGUARDANDO_RECEPCAO → EM_RECEPCAO). */
  async callReception(guicheId: string, actor: string): Promise<TicketView | null> {
    const result = await this.tx(async (client, pending) => {
      // Trava o guichê: chamadas simultâneas do mesmo guichê são serializadas aqui
      const guiche = await lockGuicheById(client, guicheId);
      if (!guiche) throw new NotFoundError('Guichê');
      if (!guiche.active) throw new ConflictError('Guichê desativado');

      if (await guicheHasOpenCall(client, guicheId)) {
        throw new ConflictError('Este guichê já tem um paciente chamado. Finalize o cadastro antes de chamar outro.');
      }
      const next = await lockNextReception(client);
      if (!next) return null;
      const row = await this.transition(client, next, 'EM_RECEPCAO', actor, pending, {
        guiche_id: guicheId,
        reception_called_at: new Date(),
      });
      pending.push({
        type: 'ticket.called',
        ticketId: row.id,
        label: ticketLabel(row.number),
        sala: 'RECEPCAO',
        guiche: guiche.code,
        at: new Date(),
      });
      return row;
    });
    return this.afterCommit(result.events, result.value);
  }

  /**
   * Recepção: cadastra o paciente no MESMO ticket (EM_RECEPCAO → AGUARDANDO_TRIAGEM).
   * O número do ticket não muda; só recebe o vínculo com o paciente.
   */
  /** Recepção: busca um paciente já cadastrado pelo CPF (para preencher o formulário). */
  async buscarPaciente(cpfInformado: string): Promise<PacienteView | null> {
    const cpf = normalizeCpf(cpfInformado);
    const { rows } = await this.pool.query<{
      cpf: string;
      name: string;
      birth_date: string | null;
      phone: string | null;
    }>(
      `SELECT cpf, name, to_char(birth_date, 'YYYY-MM-DD') AS birth_date, phone
         FROM patients WHERE cpf = $1`,
      [cpf],
    );
    const r = rows[0];
    if (!r) return null;
    return { cpf: r.cpf, nome: r.name, dataNascimento: r.birth_date, telefone: r.phone };
  }

  async registerPatient(ticketId: string, input: PatientInput, actor: string): Promise<TicketView> {
    const cpf = normalizeCpf(input.cpf);
    if (!isValidCpf(cpf)) throw new ValidationError('CPF inválido');

    const result = await this.tx(async (client, pending) => {
      const ticket = await lockTicketById(client, ticketId);
      if (!ticket) throw new NotFoundError('Ticket');

      const patient = await upsertPatient(client, {
        cpf,
        name: input.name.trim(),
        birthDate: input.birthDate ?? null,
        phone: input.phone ?? null,
      });

      if (await hasActiveTicketForPatient(client, patient.id, ticket.id)) {
        throw new ConflictError('Este paciente já possui um atendimento em andamento.');
      }

      return this.transition(client, ticket, 'AGUARDANDO_TRIAGEM', actor, pending, {
        patient_id: patient.id,
        registered_at: new Date(),
      });
    });
    return this.afterCommit(result.events, toView(result.value));
  }

  /** Triagem: chama o paciente de AGUARDANDO_TRIAGEM pela ordem de chegada da recepção. */
  async callTriage(actor: string): Promise<TicketView | null> {
    const result = await this.tx(async (client, pending) => {
      const next = await lockNextTriage(client);
      if (!next) return null;
      const row = await this.transition(client, next, 'EM_TRIAGEM', actor, pending, {
        triage_called_at: new Date(),
      });
      pending.push({
        type: 'ticket.called',
        ticketId: row.id,
        label: ticketLabel(row.number),
        sala: 'TRIAGEM',
        at: new Date(),
      });
      return row;
    });
    return this.afterCommit(result.events, result.value);
  }

  /**
   * Triagem: registra a prioridade e envia o paciente para a fila médica
   * (EM_TRIAGEM → AGUARDANDO_MEDICO). A entrada na fila (medical_queue_entered_at) é o timestamp
   * usado para desempatar pacientes com a mesma prioridade.
   */
  /**
   * Triagem: define a cor (prioridade) e encaminha.
   * - Vermelho (EMERGENCIA): vai para a sala de emergência, fora da fila comum, com alerta.
   * - Demais cores: vai para a fila médica da especialidade informada.
   */
  async finishTriage(
    ticketId: string,
    priority: PriorityLevel,
    actor: string,
    especialidadeId?: string,
  ): Promise<TicketView> {
    if (priority !== 'EMERGENCIA' && !especialidadeId) {
      throw new ValidationError('Informe a especialidade para encaminhar à fila médica.');
    }
    const result = await this.tx(async (client, pending) => {
      const ticket = await lockTicketById(client, ticketId);
      if (!ticket) throw new NotFoundError('Ticket');
      const now = new Date();
      if (priority === 'EMERGENCIA') {
        const row = await this.transition(client, ticket, 'AGUARDANDO_EMERGENCIA', actor, pending, {
          priority,
          triaged_at: now,
        });
        pending.push({ type: 'alerta.emergencia', ticketId: row.id, label: ticketLabel(row.number), at: now });
        return row;
      }
      return this.transition(client, ticket, 'AGUARDANDO_MEDICO', actor, pending, {
        priority,
        triaged_at: now,
        medical_queue_entered_at: now,
        especialidade_id: especialidadeId,
      });
    });
    return this.afterCommit(result.events, toView(result.value));
  }

  /** Sala de emergência: chama o próximo paciente vermelho (AGUARDANDO_EMERGENCIA → EM_EMERGENCIA). */
  async callEmergency(actor: string, doctorId: string | null = null): Promise<TicketView | null> {
    const result = await this.tx(async (client, pending) => {
      const next = await lockNextEmergency(client);
      if (!next) return null;
      const row = await this.transition(client, next, 'EM_EMERGENCIA', actor, pending, {
        doctor_id: doctorId,
        medical_called_at: new Date(),
      });
      pending.push({
        type: 'ticket.called',
        ticketId: row.id,
        label: ticketLabel(row.number),
        sala: 'EMERGENCIA',
        at: new Date(),
      });
      return row;
    });
    return this.afterCommit(result.events, result.value);
  }

  /**
   * Médico: chama o próximo paciente da fila médica (AGUARDANDO_MEDICO → EM_ATENDIMENTO).
   * Gravidade primeiro, depois ordem de entrada na fila. FOR UPDATE SKIP LOCKED impede
   * que dois médicos peguem o mesmo paciente.
   */
  async callNextMedical(doctorId: string, actor: string): Promise<TicketView | null> {
    const result = await this.tx(async (client, pending) => {
      const doctor = await findDoctorById(client, doctorId);
      if (!doctor) throw new NotFoundError('Médico');
      if (!doctor.active) throw new ConflictError('Médico inativo');
      // Um médico atende um paciente por vez: o anterior precisa ser finalizado antes.
      if (await findOpenMedicalTicket(client, doctorId)) {
        throw new ConflictError('Você já tem um paciente em atendimento. Finalize-o antes de chamar outro.');
      }

      if (!doctor.especialidade_id) {
        throw new ConflictError('Este médico ainda não tem especialidade cadastrada.');
      }
      const next = await lockNextMedical(client, doctor.especialidade_id);
      if (!next) return null;
      const row = await this.transition(client, next, 'EM_ATENDIMENTO', actor, pending, {
        doctor_id: doctorId,
        medical_called_at: new Date(),
      });
      pending.push({
        type: 'ticket.called',
        ticketId: row.id,
        label: ticketLabel(row.number),
        sala: 'MEDICO',
        medico: doctor.name,
        local: doctor.sala_nome ?? undefined,
        prioridade: row.priority ?? undefined,
        at: new Date(),
      });
      return row;
    });
    return this.afterCommit(result.events, result.value);
  }

  /** Médico: encerra o atendimento (EM_ATENDIMENTO → FINALIZADO). */
  async finishAttendance(ticketId: string, actor: string): Promise<TicketView> {
    const result = await this.tx(async (client, pending) => {
      const ticket = await lockTicketById(client, ticketId);
      if (!ticket) throw new NotFoundError('Ticket');
      return this.transition(client, ticket, 'FINALIZADO', actor, pending, { finished_at: new Date() });
    });
    return this.afterCommit(result.events, toView(result.value));
  }

  /**
   * Fim do dia: encerra tudo que ainda está em aberto, um por um, pelas mesmas regras de
   * transição (nada é apagado; cada senha fica com seu histórico).
   * Atendimentos em curso (no consultório ou na sala de emergência) são finalizados;
   * as esperas são canceladas.
   */
  async encerrarAtendimentosAbertos(actor: string): Promise<{ cancelados: number; finalizados: number }> {
    const { rows } = await this.pool.query<{ id: string; status: TicketStatus }>(
      `SELECT id, status FROM tickets
        WHERE status NOT IN ('FINALIZADO', 'CANCELADO')
        ORDER BY number`,
    );
    let cancelados = 0;
    let finalizados = 0;
    for (const { id, status } of rows) {
      const emCurso = status === 'EM_ATENDIMENTO' || status === 'EM_EMERGENCIA';
      try {
        if (emCurso) {
          await this.finishAttendance(id, actor);
          finalizados++;
        } else {
          await this.cancel(id, actor);
          cancelados++;
        }
      } catch (err) {
        // mudou de estado durante o encerramento (outra tela agiu): o próprio estado já é final ou válido
        if (!(err instanceof ConflictError)) throw err;
      }
    }
    return { cancelados, finalizados };
  }

  /** Cancela o atendimento em qualquer etapa anterior ao atendimento médico. */
  async cancel(ticketId: string, actor: string): Promise<TicketView> {
    const result = await this.tx(async (client, pending) => {
      const ticket = await lockTicketById(client, ticketId);
      if (!ticket) throw new NotFoundError('Ticket');
      return this.transition(client, ticket, 'CANCELADO', actor, pending, { cancelled_at: new Date() });
    });
    return this.afterCommit(result.events, toView(result.value));
  }

  /**
   * Recepção: paciente não se apresentou ao chamado. Libera o guichê e devolve o ticket à fila
   * de recepção (EM_RECEPCAO → AGUARDANDO_RECEPCAO). O número original é mantido.
   */
  async returnToReception(ticketId: string, actor: string): Promise<TicketView> {
    const result = await this.tx(async (client, pending) => {
      const ticket = await lockTicketById(client, ticketId);
      if (!ticket) throw new NotFoundError('Ticket');
      // mantém o último guichê que atendeu: preserva o histórico e impede remover um guichê com atendimentos
      return this.transition(client, ticket, 'AGUARDANDO_RECEPCAO', actor, pending, {});
    });
    return this.afterCommit(result.events, toView(result.value));
  }

  /**
   * Triagem: devolve o paciente à fila de triagem (EM_TRIAGEM → AGUARDANDO_TRIAGEM),
   * por exemplo quando ele sai da sala antes da triagem. Mantém a posição (registered_at).
   */
  async returnToTriage(ticketId: string, actor: string): Promise<TicketView> {
    const result = await this.tx(async (client, pending) => {
      const ticket = await lockTicketById(client, ticketId);
      if (!ticket) throw new NotFoundError('Ticket');
      return this.transition(client, ticket, 'AGUARDANDO_TRIAGEM', actor, pending, {
        triage_called_at: null,
      });
    });
    return this.afterCommit(result.events, toView(result.value));
  }

  /** Senha que o guichê está atendendo agora (fonte da verdade para o painel da recepção). */
  async atualDoGuiche(guicheId: string): Promise<{ ticket: TicketView | null }> {
    const row = await findOpenReceptionTicket(this.pool, guicheId);
    return { ticket: row ? toView(row) : null };
  }

  /** Senha que o médico está atendendo agora, com a sala dele. */
  async atualDoMedico(doctorId: string): Promise<{ ticket: TicketView | null; sala: string | null }> {
    const doctor = await findDoctorById(this.pool, doctorId);
    if (!doctor) throw new NotFoundError('Médico');
    const row = await findOpenMedicalTicket(this.pool, doctorId);
    return { ticket: row ? toView(row) : null, sala: doctor.sala_nome };
  }

  async getTicket(ticketId: string): Promise<TicketView> {
    const row = await findTicketById(this.pool, ticketId);
    if (!row) throw new NotFoundError('Ticket');
    return toView(row);
  }

  async getEvents(ticketId: string) {
    const row = await findTicketById(this.pool, ticketId);
    if (!row) throw new NotFoundError('Ticket');
    return listEvents(this.pool, ticketId);
  }

  // --- internos ---------------------------------------------------------------

  /** Valida a transição, grava o novo estado com controle de versão e registra o evento de auditoria. */
  private async transition(
    client: PoolClient,
    ticket: TicketRow,
    to: TicketStatus,
    actor: string,
    pending: DomainEvent[],
    columns: Partial<Record<UpdatableColumn, unknown>>,
  ): Promise<TicketRow> {
    try {
      assertTransition(ticket.status, to);
    } catch (err) {
      if (err instanceof InvalidTransitionError) throw new ConflictError(err.message);
      throw err;
    }
    let updated: TicketRow;
    try {
      updated = await updateTicketStatus(client, ticket.id, ticket.version, to, columns);
    } catch (err) {
      if ((err as Error).message === 'CONCURRENT_UPDATE') {
        throw new ConflictError('O ticket foi alterado por outro atendente. Atualize a tela e tente de novo.');
      }
      throw err;
    }
    await insertEvent(client, { ticketId: ticket.id, from: ticket.status, to, actor });
    pending.push({
      type: 'ticket.status_changed',
      ticketId: ticket.id,
      label: ticketLabel(ticket.number),
      from: ticket.status,
      to,
      actor,
      at: new Date(),
    });
    return updated;
  }

  /** Executa a transação e devolve o valor e os eventos pendentes (ainda não publicados). */
  private async tx<T>(
    fn: (client: PoolClient, pending: DomainEvent[]) => Promise<T>,
  ): Promise<{ value: T; events: DomainEvent[] }> {
    const pending: DomainEvent[] = [];
    const value = await withTransaction(this.pool, (client) => fn(client, pending));
    return { value, events: pending };
  }

  private publish(events: DomainEvent[]): void {
    for (const e of events) this.bus.publish(e);
  }

  /** Publica os eventos após o commit e devolve a visão do ticket (ou null se não havia nada). */
  private afterCommit(events: DomainEvent[], row: TicketRow | null): TicketView | null;
  private afterCommit(events: DomainEvent[], row: TicketView): TicketView;
  private afterCommit(events: DomainEvent[], row: TicketRow | TicketView | null): TicketView | null {
    this.publish(events);
    if (row === null) return null;
    return isView(row) ? row : toView(row);
  }
}

function isView(v: TicketRow | TicketView): v is TicketView {
  return 'label' in v;
}
