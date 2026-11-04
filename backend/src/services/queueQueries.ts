import type { Pool } from 'pg';
import { TicketStatus } from '../domain/status';
import { TEMPO_MAXIMO_MIN } from '../domain/priority';
import { countByStatus, findDoctorById, listMedicalQueue, listQueue } from '../repositories/ticketRepository';
import { toView, TicketView } from './ticketService';

export interface FilaSnapshot {
  geradoEm: string;
  filas: {
    recepcao: QueueSection;
    triagem: QueueSection;
    medica: QueueSection;
    emergencia: QueueSection;
    atendimento: QueueSection;
  };
}

export interface QueueSection {
  total: number;
  itens: TicketView[];
}

/** Paciente da fila médica com o tempo de espera e o sinal de reavaliação. */
export type ItemFilaMedica = TicketView & {
  esperaMin: number;
  limiteMin: number;
  /** passou do tempo máximo da cor: precisa de reavaliação */
  atrasado: boolean;
};

/** Consultas de leitura das filas. Não alteram estado. */
export class QueueQueries {
  constructor(
    private readonly pool: Pool,
    private readonly limit = 50,
  ) {}

  /** Foto de todas as filas. Usada pelos painéis e pela TV ao conectar e a cada mudança. */
  async snapshot(): Promise<FilaSnapshot> {
    const counts = await countByStatus(this.pool);
    const [recepcao, triagem, medica, emergencia, atendimento] = await Promise.all([
      this.section('AGUARDANDO_RECEPCAO', counts),
      this.section('AGUARDANDO_TRIAGEM', counts),
      this.section('AGUARDANDO_MEDICO', counts),
      this.section('AGUARDANDO_EMERGENCIA', counts),
      this.section('EM_ATENDIMENTO', counts),
    ]);

    return {
      geradoEm: new Date().toISOString(),
      filas: { recepcao, triagem, medica, emergencia, atendimento },
    };
  }

  /**
   * Fila médica na ordem de atendimento: gravidade, preferencial, chegada.
   * Com `especialidadeId`, só a fila daquela especialidade. Cada item traz o tempo de espera.
   */
  async medicalQueue(especialidadeId: string | null = null, limit = this.limit): Promise<ItemFilaMedica[]> {
    const rows = await listMedicalQueue(this.pool, especialidadeId, limit);
    return rows.map((r) => comEspera(toView(r)));
  }

  /** Fila médica do médico informado, pela especialidade dele. */
  async filaDoMedico(doctorId: string): Promise<ItemFilaMedica[]> {
    const medico = await findDoctorById(this.pool, doctorId);
    return this.medicalQueue(medico?.especialidade_id ?? null);
  }

  private async section(status: TicketStatus, counts: Record<string, number>): Promise<QueueSection> {
    const rows = await listQueue(this.pool, status, this.limit);
    return { total: counts[status] ?? 0, itens: rows.map(toView) };
  }
}

/** Calcula o tempo de espera e se o paciente passou do limite da sua cor. */
export function comEspera(t: TicketView): ItemFilaMedica {
  const entrada = t.medicalQueueEnteredAt ? new Date(t.medicalQueueEnteredAt).getTime() : Date.now();
  const esperaMin = Math.round(((Date.now() - entrada) / 60000) * 10) / 10;
  const limiteMin = t.priority ? TEMPO_MAXIMO_MIN[t.priority] : 0;
  return { ...t, esperaMin, limiteMin, atrasado: esperaMin > limiteMin };
}
