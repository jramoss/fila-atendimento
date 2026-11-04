import type { Request, Response } from 'express';
import { z } from 'zod';
import { OperadorService } from '../../services/operadorService';
import { parse, pausaBody, uuidParam } from '../validation';

const PAPEIS = ['ADMIN', 'RECEPCAO', 'TRIAGEM', 'MEDICO'] as const;

const loginBody = z.object({
  usuario: z.string().trim().min(1, 'informe o usuário').max(60),
  senha: z.string().min(1, 'informe a senha').max(200),
});

const criarBody = z.object({
  usuario: z.string().trim().min(3).max(30),
  nome: z.string().trim().min(2).max(80),
  papel: z.enum(PAPEIS),
  medicoId: z.uuid().nullish(),
  senha: z.string().min(8).max(200),
});

const atualizarBody = z
  .object({
    nome: z.string().trim().min(2).max(80).optional(),
    papel: z.enum(PAPEIS).optional(),
    medicoId: z.uuid().nullable().optional(),
    ativo: z.boolean().optional(),
    senha: z.string().min(8).max(200).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'nenhum campo para atualizar');

/** Login, logout e gestão de operadores. */
export function operadorController(service: OperadorService) {
  return {
    login: async (req: Request, res: Response) => {
      const { usuario, senha } = parse(loginBody, req.body);
      const sessao = await service.login(usuario, senha);
      if (!sessao) {
        console.warn(`[auth] login recusado: usuario=${usuario.slice(0, 30)}`);
        res.status(401).json({ error: { code: 'LOGIN_INVALIDO', message: 'Usuário ou senha incorretos.' } });
        return;
      }
      // regenera o identificador da sessão (evita fixação)
      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((err) => (err ? reject(err) : resolve())),
      );
      req.session.operadorId = sessao.id;
      console.info(`[auth] login: ${sessao.usuario} (${sessao.papel})`);
      res.json(sessao);
    },

    logout: async (req: Request, res: Response) => {
      await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
      res.clearCookie('fila.sid');
      res.json({ ok: true });
    },

    /** Quem está logado. 401 se ninguém. */
    eu: async (req: Request, res: Response) => {
      const id = req.session.operadorId;
      const sessao = id ? await service.sessaoAtual(id) : null;
      if (!sessao) {
        res.status(401).json({ error: { code: 'NAO_AUTENTICADO', message: 'Faça login para continuar.' } });
        return;
      }
      res.json(sessao);
    },

    /** O próprio operador entra em pausa (com motivo). */
    pausar: async (req: Request, res: Response) => {
      const { motivo } = parse(pausaBody, req.body);
      res.json(await service.pausar(req.sessao!.id, motivo));
    },

    /** O próprio operador retoma o atendimento. */
    retomar: async (req: Request, res: Response) => {
      res.json(await service.retomar(req.sessao!.id));
    },

    listar: async (_req: Request, res: Response) => {
      res.json({ itens: await service.listar() });
    },

    criar: async (req: Request, res: Response) => {
      const b = parse(criarBody, req.body);
      res.status(201).json(
        await service.criar({
          usuario: b.usuario,
          nome: b.nome,
          papel: b.papel,
          medicoId: b.medicoId ?? null,
          senha: b.senha,
        }),
      );
    },

    remover: async (req: Request, res: Response) => {
      await service.remover(parse(uuidParam, req.params.id), req.sessao!.id);
      res.status(204).end();
    },

    atualizar: async (req: Request, res: Response) => {
      const id = parse(uuidParam, req.params.id);
      const b = parse(atualizarBody, req.body);
      res.json(await service.atualizar(id, b));
    },
  };
}
