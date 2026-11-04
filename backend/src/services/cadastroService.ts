import type { Pool } from 'pg';
import { withTransaction } from '../db/pool';
import { ConflictError, NotFoundError } from '../domain/errors';
import {
  arquivarCadastro,
  deleteGuiche,
  deleteMedico,
  deleteSala,
  findGuiche,
  deleteEspecialidade,
  EspecialidadeRow,
  findEspecialidade,
  findMedico,
  insertEspecialidade,
  listEspecialidades,
  updateEspecialidade,
  findSala,
  GuicheRow,
  insertGuiche,
  insertMedico,
  insertSala,
  listGuiches,
  listMedicos,
  listSalas,
  MedicoRow,
  SalaRow,
  updateGuiche,
  updateMedico,
  updateSala,
} from '../repositories/cadastroRepository';

export interface MedicoInput {
  nome: string;
  crm?: string | null;
  salaId?: string | null;
  /** padrão: Clínica geral */
  especialidadeId?: string | null;
  ativo?: boolean;
}
export interface MedicoPatch {
  nome?: string;
  crm?: string;
  /** undefined = manter; null = remover da sala */
  salaId?: string | null;
  /** undefined = manter; null = sem especialidade (médico não recebe fila) */
  especialidadeId?: string | null;
  ativo?: boolean;
}
export interface EspecialidadeInput {
  codigo: string;
  nome: string;
  ativo?: boolean;
}
export interface EspecialidadePatch {
  codigo?: string;
  nome?: string;
  ativo?: boolean;
}
export interface EspecialidadeView {
  id: string;
  codigo: string;
  nome: string;
  ativo: boolean;
  /** Tem médicos ou pacientes ligados: não pode ser excluída, só desativada. */
  temHistorico: boolean;
}
export interface MedicoView {
  id: string;
  nome: string;
  crm: string | null;
  salaId: string | null;
  salaNome: string | null;
  especialidadeId: string | null;
  especialidadeNome: string | null;
  ativo: boolean;
  /** Tem atendimentos ou login de operador: não pode ser excluído, só desativado. */
  temHistorico: boolean;
}

const medicoView = (r: MedicoRow): MedicoView => ({
  id: r.id,
  nome: r.nome,
  crm: r.crm,
  salaId: r.sala_id,
  salaNome: r.sala_nome,
  especialidadeId: r.especialidade_id,
  especialidadeNome: r.especialidade_nome,
  ativo: r.active,
  temHistorico: r.tem_historico ?? false,
});

const especialidadeView = (r: EspecialidadeRow): EspecialidadeView => ({
  id: r.id,
  codigo: r.codigo,
  nome: r.nome,
  ativo: r.active,
  temHistorico: r.tem_historico ?? false,
});
import { guicheHasOpenCall, lockGuicheById } from '../repositories/ticketRepository';

/** Resultado da remoção: `arquivado` = tinha histórico, então saiu das listas e foi mantido no banco. */
export interface RemocaoView {
  arquivado: boolean;
}

export interface GuicheInput {
  codigo: string;
  nome: string;
}
export interface GuichePatch {
  codigo?: string;
  nome?: string;
  ativo?: boolean;
}
export interface SalaInput {
  codigo: string;
  nome: string;
  tipo: SalaRow['tipo'];
  ativo?: boolean;
}
export interface SalaPatch {
  codigo?: string;
  nome?: string;
  tipo?: SalaRow['tipo'];
  ativo?: boolean;
}

export interface GuicheView {
  id: string;
  codigo: string;
  nome: string | null;
  ativo: boolean;
  /** Tem atendimentos: não pode ser excluído, só desativado. */
  temHistorico: boolean;
}
export interface SalaView {
  id: string;
  codigo: string;
  nome: string;
  tipo: SalaRow['tipo'];
  ativo: boolean;
  /** Tem médicos ligados: não pode ser excluída, só desativada. */
  temHistorico: boolean;
}

const guicheView = (r: GuicheRow): GuicheView => ({
  id: r.id,
  codigo: r.code,
  nome: r.nome,
  ativo: r.active,
  temHistorico: r.tem_historico ?? false,
});
const salaView = (r: SalaRow): SalaView => ({
  id: r.id,
  codigo: r.codigo,
  nome: r.nome,
  tipo: r.tipo,
  ativo: r.active,
  temHistorico: r.tem_historico ?? false,
});

/** Código único: violação do índice vira conflito (409), não erro interno. */
function traduzirErro(err: unknown, mensagem: string): never {
  if ((err as { code?: string }).code === '23505') throw new ConflictError(mensagem);
  throw err;
}

/** Cadastro de guichês e salas. Usado pela página /cadastros. */
export class CadastroService {
  constructor(private readonly pool: Pool) {}

  // --- guichês ---------------------------------------------------------------

  async listarGuiches(): Promise<GuicheView[]> {
    return (await listGuiches(this.pool)).map(guicheView);
  }

  async criarGuiche(input: GuicheInput): Promise<GuicheView> {
    try {
      return guicheView(await insertGuiche(this.pool, { code: input.codigo, nome: input.nome }));
    } catch (err) {
      return traduzirErro(err, 'Já existe um guichê com este código.');
    }
  }

  async atualizarGuiche(id: string, patch: GuichePatch): Promise<GuicheView> {
    return withTransaction(this.pool, async (client) => {
      // Trava a linha do guichê: a checagem de chamado aberto e a desativação não se misturam com uma chamada
      const atual = await lockGuicheById(client, id);
      if (!atual) throw new NotFoundError('Guichê');
      // Não desativa um guichê que está com um paciente chamado.
      if (patch.ativo === false && atual.active && (await guicheHasOpenCall(client, id))) {
        throw new ConflictError('Este guichê está atendendo um paciente. Finalize o cadastro antes de desativá-lo.');
      }
      try {
        const row = await updateGuiche(client, id, {
          code: patch.codigo ?? null,
          nome: patch.nome ?? null,
          active: patch.ativo ?? null,
        });
        return guicheView(row!);
      } catch (err) {
        return traduzirErro(err, 'Já existe um guichê com este código.');
      }
    });
  }

  // --- médicos ---------------------------------------------------------------

  async listarMedicos(): Promise<MedicoView[]> {
    return (await listMedicos(this.pool)).map(medicoView);
  }

  async criarMedico(input: MedicoInput): Promise<MedicoView> {
    if (input.salaId) await this.exigirSalaAtiva(input.salaId);
    const especialidadeId = input.especialidadeId ?? (await this.especialidadePadrao());
    await this.exigirEspecialidadeAtiva(especialidadeId);
    try {
      const id = await insertMedico(this.pool, {
        nome: input.nome,
        crm: input.crm ?? null,
        salaId: input.salaId ?? null,
        especialidadeId,
        active: input.ativo ?? true,
      });
      const row = await findMedico(this.pool, id);
      return medicoView(row!);
    } catch (err) {
      return traduzirErro(err, 'Já existe um médico com este CRM.');
    }
  }

  async atualizarMedico(id: string, patch: MedicoPatch): Promise<MedicoView> {
    const atual = await findMedico(this.pool, id);
    if (!atual) throw new NotFoundError('Médico');
    if (patch.salaId) await this.exigirSalaAtiva(patch.salaId);
    if (patch.especialidadeId) await this.exigirEspecialidadeAtiva(patch.especialidadeId);
    try {
      await updateMedico(this.pool, id, {
        nome: patch.nome ?? null,
        crm: patch.crm ?? null,
        salaId: patch.salaId === undefined ? undefined : patch.salaId,
        especialidadeId: patch.especialidadeId === undefined ? undefined : patch.especialidadeId,
        active: patch.ativo ?? null,
      });
      return medicoView((await findMedico(this.pool, id))!);
    } catch (err) {
      return traduzirErro(err, 'Já existe um médico com este CRM.');
    }
  }

  // --- especialidades ------------------------------------------------------------

  async listarEspecialidades(): Promise<EspecialidadeView[]> {
    return (await listEspecialidades(this.pool)).map(especialidadeView);
  }

  async criarEspecialidade(input: EspecialidadeInput): Promise<EspecialidadeView> {
    try {
      return especialidadeView(
        await insertEspecialidade(this.pool, { codigo: input.codigo, nome: input.nome, active: input.ativo ?? true }),
      );
    } catch (err) {
      return traduzirErro(err, 'Já existe uma especialidade com este código.');
    }
  }

  async atualizarEspecialidade(id: string, patch: EspecialidadePatch): Promise<EspecialidadeView> {
    const atual = await findEspecialidade(this.pool, id);
    if (!atual) throw new NotFoundError('Especialidade');
    try {
      const row = await updateEspecialidade(this.pool, id, {
        codigo: patch.codigo ?? null,
        nome: patch.nome ?? null,
        active: patch.ativo ?? null,
      });
      return especialidadeView(row!);
    } catch (err) {
      return traduzirErro(err, 'Já existe uma especialidade com este código.');
    }
  }

  /**
   * Exclui de vez quando não há histórico. Se houver (23503), arquiva: o cadastro sai das listas,
   * mas as senhas e os eventos que o referenciam continuam no banco.
   */
  private async excluirOuArquivar(
    tabela: 'guiches' | 'salas' | 'doctors' | 'especialidades',
    id: string,
    apagar: () => Promise<number>,
  ): Promise<RemocaoView> {
    try {
      await apagar();
      return { arquivado: false };
    } catch (err) {
      if ((err as { code?: string }).code !== '23503') throw err;
      await arquivarCadastro(this.pool, tabela, id);
      return { arquivado: true };
    }
  }

  /** Remove uma especialidade desativada. Com médicos ou pacientes ligados, arquiva. */
  async removerEspecialidade(id: string): Promise<RemocaoView> {
    const atual = await findEspecialidade(this.pool, id);
    if (!atual) throw new NotFoundError('Especialidade');
    if (atual.active) throw new ConflictError('Desative a especialidade antes de remover.');
    return this.excluirOuArquivar('especialidades', id, () => deleteEspecialidade(this.pool, id));
  }

  private async especialidadePadrao(): Promise<string> {
    const r = await this.pool.query<{ id: string }>(`SELECT id FROM especialidades WHERE codigo = 'CLIN'`);
    if (!r.rows[0]) throw new ConflictError('Cadastre a especialidade Clínica geral (código CLIN).');
    return r.rows[0].id;
  }

  private async exigirEspecialidadeAtiva(especialidadeId: string): Promise<void> {
    const esp = await findEspecialidade(this.pool, especialidadeId);
    if (!esp) throw new NotFoundError('Especialidade');
    if (!esp.active) throw new ConflictError('Esta especialidade está desativada.');
  }

  private async exigirSalaAtiva(salaId: string): Promise<void> {
    const sala = await findSala(this.pool, salaId);
    if (!sala) throw new NotFoundError('Sala');
    if (!sala.active) throw new ConflictError('Esta sala está desativada.');
  }

  // --- salas -----------------------------------------------------------------

  async listarSalas(): Promise<SalaView[]> {
    return (await listSalas(this.pool)).map(salaView);
  }

  async criarSala(input: SalaInput): Promise<SalaView> {
    try {
      return salaView(
        await insertSala(this.pool, {
          codigo: input.codigo,
          nome: input.nome,
          tipo: input.tipo,
          active: input.ativo ?? true,
        }),
      );
    } catch (err) {
      return traduzirErro(err, 'Já existe uma sala com este código.');
    }
  }

  /** Remove um guichê desativado. Com histórico de atendimentos, arquiva (o histórico é mantido). */
  async removerGuiche(id: string): Promise<RemocaoView> {
    const atual = await findGuiche(this.pool, id);
    if (!atual) throw new NotFoundError('Guichê');
    if (atual.active) throw new ConflictError('Desative o guichê antes de remover.');
    return this.excluirOuArquivar('guiches', id, () => deleteGuiche(this.pool, id));
  }

  /** Remove um médico desativado. Com atendimentos ou operador ligado, arquiva. */
  async removerMedico(id: string): Promise<RemocaoView> {
    const atual = await findMedico(this.pool, id);
    if (!atual) throw new NotFoundError('Médico');
    if (atual.active) throw new ConflictError('Desative o médico antes de remover.');
    return this.excluirOuArquivar('doctors', id, () => deleteMedico(this.pool, id));
  }

  /** Remove uma sala desativada e sem histórico/vínculo com médicos. */
  async removerSala(id: string): Promise<RemocaoView> {
    const atual = await findSala(this.pool, id);
    if (!atual) throw new NotFoundError('Sala');
    if (atual.active) throw new ConflictError('Desative a sala antes de remover.');
    return this.excluirOuArquivar('salas', id, () => deleteSala(this.pool, id));
  }

  async atualizarSala(id: string, patch: SalaPatch): Promise<SalaView> {
    const atual = await findSala(this.pool, id);
    if (!atual) throw new NotFoundError('Sala');
    try {
      const row = await updateSala(this.pool, id, {
        codigo: patch.codigo ?? null,
        nome: patch.nome ?? null,
        tipo: patch.tipo ?? null,
        active: patch.ativo ?? null,
      });
      return salaView(row!);
    } catch (err) {
      return traduzirErro(err, 'Já existe uma sala com este código.');
    }
  }
}
