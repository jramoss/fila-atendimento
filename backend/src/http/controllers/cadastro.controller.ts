import type { Request, Response } from 'express';
import { CadastroService } from '../../services/cadastroService';
import {
  especialidadeAtualizacao,
  especialidadeCriacao,
  guicheAtualizacao,
  guicheCriacao,
  medicoAtualizacao,
  medicoCriacao,
  parse,
  salaAtualizacao,
  salaCriacao,
  uuidParam,
} from '../validation';

/** Handlers do cadastro de guichês e salas. As regras ficam no CadastroService. */
export function cadastroController(service: CadastroService) {
  const idParam = (req: Request): string => parse(uuidParam, req.params.id);

  return {
    listarGuiches: async (_req: Request, res: Response) => {
      res.json({ itens: await service.listarGuiches() });
    },
    criarGuiche: async (req: Request, res: Response) => {
      const body = parse(guicheCriacao, req.body);
      res.status(201).json(await service.criarGuiche({ codigo: body.codigo, nome: body.nome }));
    },
    atualizarGuiche: async (req: Request, res: Response) => {
      const body = parse(guicheAtualizacao, req.body);
      res.json(await service.atualizarGuiche(idParam(req), body));
    },

    listarEspecialidades: async (_req: Request, res: Response) => {
      res.json({ itens: await service.listarEspecialidades() });
    },
    criarEspecialidade: async (req: Request, res: Response) => {
      res.status(201).json(await service.criarEspecialidade(parse(especialidadeCriacao, req.body)));
    },
    atualizarEspecialidade: async (req: Request, res: Response) => {
      res.json(await service.atualizarEspecialidade(idParam(req), parse(especialidadeAtualizacao, req.body)));
    },
    removerEspecialidade: async (req: Request, res: Response) => {
      res.json(await service.removerEspecialidade(idParam(req)));
    },

    listarMedicos: async (_req: Request, res: Response) => {
      res.json({ itens: await service.listarMedicos() });
    },
    criarMedico: async (req: Request, res: Response) => {
      const b = parse(medicoCriacao, req.body);
      res.status(201).json(
        await service.criarMedico({
          nome: b.nome,
          crm: b.crm ?? null,
          salaId: b.salaId ?? null,
          especialidadeId: b.especialidadeId ?? undefined,
          ativo: b.ativo,
        }),
      );
    },
    atualizarMedico: async (req: Request, res: Response) => {
      res.json(await service.atualizarMedico(idParam(req), parse(medicoAtualizacao, req.body)));
    },

    removerGuiche: async (req: Request, res: Response) => {
      res.json(await service.removerGuiche(idParam(req)));
    },
    removerMedico: async (req: Request, res: Response) => {
      res.json(await service.removerMedico(idParam(req)));
    },
    removerSala: async (req: Request, res: Response) => {
      res.json(await service.removerSala(idParam(req)));
    },

    listarSalas: async (_req: Request, res: Response) => {
      res.json({ itens: await service.listarSalas() });
    },
    criarSala: async (req: Request, res: Response) => {
      res.status(201).json(await service.criarSala(parse(salaCriacao, req.body)));
    },
    atualizarSala: async (req: Request, res: Response) => {
      res.json(await service.atualizarSala(idParam(req), parse(salaAtualizacao, req.body)));
    },
  };
}
