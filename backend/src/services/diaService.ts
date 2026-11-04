import type { Pool } from 'pg';
import { EventBus } from '../events/bus';
import { ConflictError } from '../domain/errors';
import { TicketService } from './ticketService';

export interface DiaView {
  aberto: boolean;
  iniciadoEm: string | null;
  iniciadoPor: string | null;
}

export interface EncerramentoView {
  cancelados: number;
  finalizados: number;
}

/**
 * Início e fim do dia de atendimento.
 *   - Iniciar: abre o dia. Só com o dia aberto o totem emite senhas.
 *   - Encerrar: fecha o dia e encerra o que ficou em aberto (esperas canceladas, atendimentos
 *     em curso finalizados). Nada é apagado: senhas e eventos ficam no histórico.
 * O painel gerencial conta "hoje" a partir do início do dia aberto, então a tela zera ao iniciar.
 */
export class DiaService {
  constructor(
    private readonly pool: Pool,
    private readonly bus: EventBus,
    private readonly tickets: TicketService,
  ) {}

  async atual(): Promise<DiaView> {
    const { rows } = await this.pool.query<{ iniciado_em: Date; iniciado_por: string }>(
      `SELECT iniciado_em, iniciado_por FROM dias_atendimento WHERE encerrado_em IS NULL`,
    );
    const dia = rows[0];
    return dia
      ? { aberto: true, iniciadoEm: dia.iniciado_em.toISOString(), iniciadoPor: dia.iniciado_por }
      : { aberto: false, iniciadoEm: null, iniciadoPor: null };
  }

  async estaAberto(): Promise<boolean> {
    return (await this.atual()).aberto;
  }

  async iniciar(actor: string): Promise<DiaView> {
    try {
      await this.pool.query(`INSERT INTO dias_atendimento (iniciado_por) VALUES ($1)`, [actor]);
    } catch (err) {
      // índice dias_um_aberto: já existe um dia aberto
      if ((err as { code?: string }).code === '23505') throw new ConflictError('O dia de atendimento já está aberto.');
      throw err;
    }
    const view = await this.atual();
    this.bus.publish({ type: 'dia.mudou', aberto: true, at: new Date() });
    return view;
  }

  async encerrar(actor: string): Promise<EncerramentoView> {
    // fecha o dia antes de limpar as filas: o totem deixa de emitir senhas imediatamente
    const { rowCount } = await this.pool.query(
      `UPDATE dias_atendimento SET encerrado_em = now(), encerrado_por = $1 WHERE encerrado_em IS NULL`,
      [actor],
    );
    if (!rowCount) throw new ConflictError('Não há dia de atendimento aberto para encerrar.');
    const resumo = await this.tickets.encerrarAtendimentosAbertos(actor);
    this.bus.publish({ type: 'dia.mudou', aberto: false, at: new Date() });
    return resumo;
  }
}
