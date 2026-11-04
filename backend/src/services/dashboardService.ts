import type { Pool } from 'pg';

/**
 * Indicadores gerenciais calculados no banco, em uma única ida por bloco.
 * Não traz nome de paciente nem dado pessoal: só contagens, tempos e rótulos de senha.
 * "Hoje" = desde 00:00 do fuso do banco.
 */
export interface DashboardResumo {
  geradoEm: string;
  filas: Array<{ status: string; total: number; esperaMaximaMin: number }>;
  hoje: { emitidos: number; finalizados: number; cancelados: number };
  tempos: { esperaAteMedicoMin: number | null; esperaFilaMedicaMin: number | null; duracaoAtendimentoMin: number | null };
  prioridadesNaFilaMedica: Array<{ prioridade: string; total: number }>;
  chamadasHoje: { recepcao: number; triagem: number; medico: number };
  recursos: { guichesAtivos: number; guichesOcupados: number; salasAtivas: number; medicosAtivos: number };
  atendimentosEmCurso: Array<{ ticket: string; medico: string; sala: string | null; desde: string }>;
  equipe: Array<{
    nome: string;
    papel: string;
    medicoNome: string | null;
    pausado: boolean;
    motivoPausa: string | null;
    pausadoEm: string | null;
  }>;
}

// "Hoje" começa no início do dia de atendimento aberto; sem dia aberto, à meia-noite.
// Os dados antigos continuam no banco: só os totais recomeçam.
const DIA = "COALESCE((SELECT iniciado_em FROM dias_atendimento WHERE encerrado_em IS NULL), date_trunc('day', now()))";

const minutos = (segundos: number | null): number | null =>
  segundos === null ? null : Math.round((segundos / 60) * 10) / 10;

export class DashboardService {
  constructor(private readonly pool: Pool) {}

  /**
   * Operadores com sessão válida agora (logados), com o estado de pausa de cada um.
   * A sessão fica no banco (user_sessions); só entra quem tem sessão não expirada.
   */
  private async equipe(): Promise<DashboardResumo['equipe']> {
    let rows: Array<{
      nome: string;
      papel: string;
      medico_nome: string | null;
      pausado_em: Date | null;
      motivo_pausa: string | null;
    }>;
    try {
      ({ rows } = await this.pool.query(
        `SELECT o.nome, o.papel, d.name AS medico_nome, o.pausado_em, o.motivo_pausa
           FROM operadores o
           LEFT JOIN doctors d ON d.id = o.medico_id
          WHERE o.ativo
            AND o.id IN (
              SELECT (s.sess::json ->> 'operadorId')::uuid
                FROM user_sessions s
               WHERE s.expire > now() AND s.sess::json ->> 'operadorId' IS NOT NULL
            )
          ORDER BY o.pausado_em IS NOT NULL, o.nome`,
      ));
    } catch (err) {
      // a tabela de sessões é criada pelo servidor na inicialização; sem ela, não há quem esteja logado
      if ((err as { code?: string }).code === '42P01') return [];
      throw err;
    }
    return rows.map((r) => ({
      nome: r.nome,
      papel: r.papel,
      medicoNome: r.medico_nome,
      pausado: r.pausado_em !== null,
      motivoPausa: r.motivo_pausa,
      pausadoEm: r.pausado_em ? r.pausado_em.toISOString() : null,
    }));
  }

  async resumo(): Promise<DashboardResumo> {
    const [filas, hoje, tempos, prioridades, chamadas, recursos, emCurso] = await Promise.all([
      this.pool.query<{ status: string; total: number; espera_max: number | null }>(
        `SELECT status, count(*)::int AS total,
                extract(epoch FROM now() - min(
                  CASE status
                    WHEN 'AGUARDANDO_TRIAGEM' THEN registered_at
                    WHEN 'AGUARDANDO_MEDICO' THEN medical_queue_entered_at
                    ELSE issued_at
                  END)) AS espera_max
           FROM tickets
          WHERE status IN ('AGUARDANDO_RECEPCAO','EM_RECEPCAO','AGUARDANDO_TRIAGEM','EM_TRIAGEM','AGUARDANDO_MEDICO','EM_ATENDIMENTO')
          GROUP BY status`,
      ),
      this.pool.query<{ emitidos: number; finalizados: number; cancelados: number }>(
        `SELECT count(*) FILTER (WHERE issued_at >= ${DIA})::int AS emitidos,
                count(*) FILTER (WHERE status = 'FINALIZADO' AND finished_at >= ${DIA})::int AS finalizados,
                count(*) FILTER (WHERE status = 'CANCELADO' AND cancelled_at >= ${DIA})::int AS cancelados
           FROM tickets`,
      ),
      this.pool.query<{ espera_medico: number | null; espera_fila: number | null; atendimento: number | null }>(
        `SELECT avg(extract(epoch FROM medical_called_at - issued_at))
                  FILTER (WHERE medical_called_at >= ${DIA}) AS espera_medico,
                avg(extract(epoch FROM medical_called_at - medical_queue_entered_at))
                  FILTER (WHERE medical_called_at >= ${DIA}) AS espera_fila,
                avg(extract(epoch FROM finished_at - medical_called_at))
                  FILTER (WHERE finished_at >= ${DIA}) AS atendimento
           FROM tickets`,
      ),
      this.pool.query<{ prioridade: string; total: number }>(
        `SELECT priority::text AS prioridade, count(*)::int AS total
           FROM tickets WHERE status = 'AGUARDANDO_MEDICO'
          GROUP BY priority ORDER BY priority`,
      ),
      this.pool.query<{ recepcao: number; triagem: number; medico: number }>(
        `SELECT count(*) FILTER (WHERE reception_called_at >= ${DIA})::int AS recepcao,
                count(*) FILTER (WHERE triage_called_at >= ${DIA})::int AS triagem,
                count(*) FILTER (WHERE medical_called_at >= ${DIA})::int AS medico
           FROM tickets`,
      ),
      this.pool.query<{ guiches_ativos: number; guiches_ocupados: number; salas_ativas: number; medicos_ativos: number }>(
        `SELECT (SELECT count(*) FROM guiches WHERE active)::int AS guiches_ativos,
                (SELECT count(DISTINCT guiche_id) FROM tickets WHERE status = 'EM_RECEPCAO')::int AS guiches_ocupados,
                (SELECT count(*) FROM salas WHERE active)::int AS salas_ativas,
                (SELECT count(*) FROM doctors WHERE active)::int AS medicos_ativos`,
      ),
      this.pool.query<{ ticket: number; medico: string; sala: string | null; desde: Date }>(
        `SELECT t.number AS ticket, d.name AS medico, s.nome AS sala, t.medical_called_at AS desde
           FROM tickets t
           JOIN doctors d ON d.id = t.doctor_id
           LEFT JOIN salas s ON s.id = d.sala_id
          WHERE t.status = 'EM_ATENDIMENTO'
          ORDER BY t.medical_called_at`,
      ),
    ]);

    const t = tempos.rows[0];
    const r = recursos.rows[0];
    const equipe = await this.equipe();
    return {
      equipe,
      geradoEm: new Date().toISOString(),
      filas: filas.rows.map((f) => ({
        status: f.status,
        total: f.total,
        esperaMaximaMin: f.espera_max === null ? 0 : Math.round((Number(f.espera_max) / 60) * 10) / 10,
      })),
      hoje: hoje.rows[0],
      tempos: {
        esperaAteMedicoMin: minutos(t.espera_medico === null ? null : Number(t.espera_medico)),
        esperaFilaMedicaMin: minutos(t.espera_fila === null ? null : Number(t.espera_fila)),
        duracaoAtendimentoMin: minutos(t.atendimento === null ? null : Number(t.atendimento)),
      },
      prioridadesNaFilaMedica: prioridades.rows,
      chamadasHoje: chamadas.rows[0],
      recursos: {
        guichesAtivos: r.guiches_ativos,
        guichesOcupados: r.guiches_ocupados,
        salasAtivas: r.salas_ativas,
        medicosAtivos: r.medicos_ativos,
      },
      atendimentosEmCurso: emCurso.rows.map((a) => ({
        ticket: `T-${a.ticket}`,
        medico: a.medico,
        sala: a.sala,
        desde: a.desde.toISOString(),
      })),
    };
  }
}
