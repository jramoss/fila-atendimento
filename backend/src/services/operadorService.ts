import type { Pool } from 'pg';
import { conferirSenha, gerarHash, validarNovaSenha } from '../auth/senha';
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors';
import { MotivoPausa } from '../domain/pausa';
import {
  countAdminsAtivos,
  countOperadores,
  definirPausa,
  limparPausa,
  findOperadorById,
  findOperadorByUsuario,
  deleteOperador,
  insertOperador,
  listOperadores,
  OperadorRow,
  Papel,
  updateOperador,
} from '../repositories/operadorRepository';

/** O que a sessão guarda sobre o operador logado. Nunca inclui o hash da senha. */
export interface Sessao {
  id: string;
  usuario: string;
  nome: string;
  papel: Papel;
  medicoId: string | null;
  medicoNome: string | null;
  /** Em pausa: não pode chamar pacientes até retomar. */
  pausado: boolean;
  motivoPausa: MotivoPausa | null;
  pausadoEm: string | null;
}

export interface OperadorView {
  id: string;
  usuario: string;
  nome: string;
  papel: Papel;
  medicoId: string | null;
  medicoNome: string | null;
  ativo: boolean;
}

const PAPEIS: readonly Papel[] = ['ADMIN', 'RECEPCAO', 'TRIAGEM', 'MEDICO'];
const USUARIO = /^[a-z0-9._-]{3,30}$/;

const view = (r: OperadorRow): OperadorView => ({
  id: r.id,
  usuario: r.usuario,
  nome: r.nome,
  papel: r.papel,
  medicoId: r.medico_id,
  medicoNome: r.medico_nome,
  ativo: r.ativo,
});

const sessaoDe = (r: OperadorRow): Sessao => ({
  id: r.id,
  usuario: r.usuario,
  nome: r.nome,
  papel: r.papel,
  medicoId: r.medico_id,
  medicoNome: r.medico_nome,
  pausado: r.pausado_em !== null,
  motivoPausa: (r.motivo_pausa as MotivoPausa | null) ?? null,
  pausadoEm: r.pausado_em ? r.pausado_em.toISOString() : null,
});

export class OperadorService {
  constructor(private readonly pool: Pool) {}

  /** Confere usuário e senha. Retorna a sessão ou null (mensagem genérica, sem dizer qual campo errou). */
  async login(usuario: string, senha: string): Promise<Sessao | null> {
    const r = await findOperadorByUsuario(this.pool, usuario.trim().toLowerCase());
    if (!r || !r.ativo) {
      // gasta o mesmo tempo de uma verificação real, para não revelar quais usuários existem
      conferirSenha(senha, '00', '00');
      return null;
    }
    return conferirSenha(senha, r.senha_salt, r.senha_hash) ? sessaoDe(r) : null;
  }

  /** Pausa o próprio operador com um motivo da lista. Chamar de novo troca o motivo. */
  async pausar(id: string, motivo: MotivoPausa): Promise<Sessao> {
    const atual = await findOperadorById(this.pool, id);
    if (!atual || !atual.ativo) throw new NotFoundError('Operador');
    await definirPausa(this.pool, id, motivo);
    return (await this.sessaoAtual(id))!;
  }

  /** Retoma o atendimento: o operador volta a poder chamar pacientes. */
  async retomar(id: string): Promise<Sessao> {
    const atual = await findOperadorById(this.pool, id);
    if (!atual || !atual.ativo) throw new NotFoundError('Operador');
    await limparPausa(this.pool, id);
    return (await this.sessaoAtual(id))!;
  }

  /** Recarrega o operador da sessão (ex.: se foi desativado depois do login). */
  async sessaoAtual(id: string): Promise<Sessao | null> {
    const r = await findOperadorById(this.pool, id);
    return r && r.ativo ? sessaoDe(r) : null;
  }

  /**
   * Primeira execução: cria o administrador a partir de variáveis de ambiente.
   * Só cria se não existir nenhum operador, e não define senha padrão no código.
   */
  async garantirAdministrador(usuario: string | undefined, senha: string | undefined): Promise<boolean> {
    if ((await countOperadores(this.pool)) > 0) return false;
    if (!usuario || !senha) {
      console.warn('[auth] nenhum operador cadastrado. Defina ADMIN_USUARIO e ADMIN_SENHA para criar o administrador.');
      return false;
    }
    const erro = validarNovaSenha(senha);
    if (erro) throw new ValidationError(`ADMIN_SENHA inválida: ${erro}`);
    await this.criar({ usuario, nome: 'Administrador', papel: 'ADMIN', medicoId: null, senha });
    console.info(`[auth] administrador "${usuario}" criado a partir do ambiente.`);
    return true;
  }

  async listar(): Promise<OperadorView[]> {
    return (await listOperadores(this.pool)).map(view);
  }

  async criar(input: {
    usuario: string;
    nome: string;
    papel: Papel;
    medicoId: string | null;
    senha: string;
  }): Promise<OperadorView> {
    const usuario = input.usuario.trim().toLowerCase();
    if (!USUARIO.test(usuario)) {
      throw new ValidationError('Usuário: use de 3 a 30 letras minúsculas, números, ponto, traço ou underline.');
    }
    if (!PAPEIS.includes(input.papel)) throw new ValidationError('Papel inválido.');
    if (input.papel === 'MEDICO' && !input.medicoId) {
      throw new ValidationError('Operador médico precisa estar ligado a um médico cadastrado.');
    }
    if (input.papel !== 'MEDICO' && input.medicoId) {
      throw new ValidationError('Só o papel Médico pode ser ligado a um médico cadastrado.');
    }
    const erro = validarNovaSenha(input.senha);
    if (erro) throw new ValidationError(erro);

    const { salt, hash } = gerarHash(input.senha);
    try {
      const id = await insertOperador(this.pool, {
        usuario,
        nome: input.nome.trim(),
        papel: input.papel,
        medicoId: input.medicoId,
        salt,
        hash,
      });
      const row = await findOperadorById(this.pool, id);
      return view(row!);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '23505') throw new ConflictError('Já existe operador com este usuário ou este médico.');
      if (code === '23514') throw new ValidationError('Dados do operador não atendem às regras.');
      throw err;
    }
  }

  /** Remove um operador desativado. Não remove a si mesmo nem o último administrador ativo. */
  async remover(id: string, quemRemove: string): Promise<void> {
    const atual = await findOperadorById(this.pool, id);
    if (!atual) throw new NotFoundError('Operador');
    if (atual.ativo) throw new ConflictError('Desative o operador antes de remover.');
    if (id === quemRemove) throw new ConflictError('Você não pode remover o seu próprio usuário.');
    await deleteOperador(this.pool, id);
  }

  async atualizar(
    id: string,
    patch: { nome?: string; papel?: Papel; medicoId?: string | null; ativo?: boolean; senha?: string },
  ): Promise<OperadorView> {
    const atual = await findOperadorById(this.pool, id);
    if (!atual) throw new NotFoundError('Operador');

    if (patch.papel && !PAPEIS.includes(patch.papel)) throw new ValidationError('Papel inválido.');
    const novoPapel = patch.papel ?? atual.papel;
    const novoMedico = patch.medicoId === undefined ? atual.medico_id : patch.medicoId;
    if (novoPapel === 'MEDICO' && !novoMedico) {
      throw new ValidationError('Operador médico precisa estar ligado a um médico cadastrado.');
    }
    if (novoPapel !== 'MEDICO' && novoMedico) {
      throw new ValidationError('Só o papel Médico pode ser ligado a um médico cadastrado.');
    }

    // Nunca fica sem nenhum administrador ativo
    const perdeAdmin = atual.papel === 'ADMIN' && atual.ativo && (novoPapel !== 'ADMIN' || patch.ativo === false);
    if (perdeAdmin && (await countAdminsAtivos(this.pool)) <= 1) {
      throw new ConflictError('É preciso manter pelo menos um administrador ativo.');
    }

    let senha: { salt: string; hash: string } | null = null;
    if (patch.senha !== undefined) {
      const erro = validarNovaSenha(patch.senha);
      if (erro) throw new ValidationError(erro);
      senha = gerarHash(patch.senha);
    }

    try {
      await updateOperador(this.pool, id, {
        nome: patch.nome?.trim() ?? null,
        papel: patch.papel ?? null,
        medicoId: patch.medicoId === undefined ? undefined : patch.medicoId,
        ativo: patch.ativo ?? null,
        senha,
      });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '23505') throw new ConflictError('Este médico já está ligado a outro operador.');
      if (code === '23514') throw new ValidationError('Dados do operador não atendem às regras.');
      throw err;
    }
    return view((await findOperadorById(this.pool, id))!);
  }
}
