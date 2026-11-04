import type { Request, Response } from 'express';
import { TicketService } from '../../services/ticketService';
import { parse, uuidParam, guicheBody, cadastroBody, triagemBody, emissaoBody } from '../validation';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../domain/errors';
import { isValidCpf, normalizeCpf } from '../../domain/cpf';

/** Operador que executou a ação. Vem do cabeçalho x-operador até existir autenticação. */
function operador(req: Request): string {
  // Quem age é o operador logado (sessão), não um cabeçalho que o cliente escolhe.
  return req.sessao?.usuario ?? 'sistema';
}

/** Médico logado: o médico do atendimento é sempre o do próprio login. */
function medicoDaSessao(req: Request): string {
  const id = req.sessao?.medicoId;
  if (!id) throw new AppError(403, 'Este login não está ligado a um médico.', 'SEM_PERMISSAO');
  return id;
}

const idParam = (req: Request): string => parse(uuidParam, req.params.id);

/**
 * Handlers do fluxo do paciente. Cada um valida a entrada, chama o serviço e responde.
 * Regras de negócio ficam no TicketService; aqui só há HTTP.
 * Quando a fila está vazia, as rotas de chamada respondem 200 com { ticket: null }.
 */
export function atendimentoController(service: TicketService) {
  return {
    /** Recepção: dados de um paciente já cadastrado, para preencher o formulário pelo CPF. */
    buscarPaciente: async (req: Request, res: Response) => {
      const cpf = normalizeCpf(String(req.body?.cpf ?? ''));
      if (!isValidCpf(cpf)) throw new ValidationError('CPF inválido');
      const paciente = await service.buscarPaciente(cpf);
      if (!paciente) throw new NotFoundError('Paciente');
      res.json(paciente);
    },

    /** Totem: retira um ticket. */
    emitirTicket: async (req: Request, res: Response) => {
      // totem: geral (padrão) ou preferencial (idoso, gestante, lactante, PCD, autista)
      const corpo = parse(emissaoBody, req.body);
      const preferencial = corpo?.tipo === 'PREFERENCIAL';
      res.status(201).json(await service.issue(operador(req), preferencial));
    },

    /** Sala de emergência: o médico chama o próximo paciente vermelho. */
    chamarEmergencia: async (req: Request, res: Response) => {
      res.json({ ticket: await service.callEmergency(operador(req), req.sessao?.medicoId ?? null) });
    },

    /** Recepção: chama o próximo ticket para o guichê informado. */
    chamarRecepcao: async (req: Request, res: Response) => {
      const { guicheId } = parse(guicheBody, req.body);
      res.json({ ticket: await service.callReception(guicheId, operador(req)) });
    },

    /** Recepção: vincula o paciente ao MESMO ticket e envia para a triagem. */
    cadastrarPaciente: async (req: Request, res: Response) => {
      const body = parse(cadastroBody, req.body);
      const ticket = await service.registerPatient(
        idParam(req),
        {
          cpf: body.cpf,
          name: body.nome,
          birthDate: body.dataNascimento ?? null,
          phone: body.telefone ?? null,
        },
        operador(req),
      );
      res.json(ticket);
    },

    /** Triagem: chama o próximo paciente pela ordem de chegada da recepção. */
    chamarTriagem: async (req: Request, res: Response) => {
      res.json({ ticket: await service.callTriage(operador(req)) });
    },

    /** Triagem: define a prioridade e envia o paciente para a fila médica. */
    concluirTriagem: async (req: Request, res: Response) => {
      const { prioridade, especialidadeId } = parse(triagemBody, req.body);
      res.json(await service.finishTriage(idParam(req), prioridade, operador(req), especialidadeId ?? undefined));
    },

    /** Médico: chama o próximo paciente da fila médica (gravidade, depois chegada). */
    chamarMedico: async (req: Request, res: Response) => {
      res.json({ ticket: await service.callNextMedical(medicoDaSessao(req), operador(req)) });
    },

    /** Recepção: senha que este guichê está atendendo agora (para recarregar o painel). */
    atualRecepcao: async (req: Request, res: Response) => {
      const guicheId = parse(uuidParam, req.query.guicheId);
      res.json(await service.atualDoGuiche(guicheId));
    },

    /** Médico: senha que este médico está atendendo agora (para recarregar o painel). */
    atualMedico: async (req: Request, res: Response) => {
      res.json(await service.atualDoMedico(medicoDaSessao(req)));
    },

    /** Médico: encerra o atendimento. */
    finalizarAtendimento: async (req: Request, res: Response) => {
      // só finaliza o paciente que está com este médico
      const medico = medicoDaSessao(req);
      const ticket = await service.getTicket(idParam(req));
      if (ticket.doctorId !== medico) {
        throw new ConflictError('Este paciente não está em atendimento com você.');
      }
      res.json(await service.finishAttendance(ticket.id, operador(req)));
    },

    /** Recepção: paciente não se apresentou; devolve o ticket à fila de recepção. */
    voltarRecepcao: async (req: Request, res: Response) => {
      res.json(await service.returnToReception(idParam(req), operador(req)));
    },

    /** Triagem: devolve o paciente à fila de triagem, mantendo a posição. */
    voltarTriagem: async (req: Request, res: Response) => {
      res.json(await service.returnToTriage(idParam(req), operador(req)));
    },

    cancelar: async (req: Request, res: Response) => {
      res.json(await service.cancel(idParam(req), operador(req)));
    },

    consultarTicket: async (req: Request, res: Response) => {
      res.json(await service.getTicket(idParam(req)));
    },

    historico: async (req: Request, res: Response) => {
      res.json(await service.getEvents(idParam(req)));
    },
  };
}
