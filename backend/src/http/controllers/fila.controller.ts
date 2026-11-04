import type { Request, Response } from 'express';
import { QueueQueries } from '../../services/queueQueries';

/** Consultas de filas para painéis, TV e tela do médico. Somente leitura. */
export function filaController(queries: QueueQueries) {
  return {
    /** Foto de todas as filas. */
    filas: async (_req: Request, res: Response) => {
      res.json(await queries.snapshot());
    },

    /**
     * Fila médica na ordem de atendimento.
     * Médico logado: só a fila da sua especialidade. Demais perfis: todas as filas.
     */
    filaMedica: async (req: Request, res: Response) => {
      const medicoId = req.sessao?.papel === 'MEDICO' ? req.sessao.medicoId : null;
      const itens = medicoId ? await queries.filaDoMedico(medicoId) : await queries.medicalQueue();
      res.json({ itens });
    },
  };
}
