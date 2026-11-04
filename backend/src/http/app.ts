import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';
import { AppError, ConflictError } from '../domain/errors';
import { TicketService } from '../services/ticketService';
import { DiaService } from '../services/diaService';
import { QueueQueries } from '../services/queueQueries';
import { CadastroService } from '../services/cadastroService';
import { DashboardService } from '../services/dashboardService';
import { OperadorService } from '../services/operadorService';
import { criarGuardas } from './auth';
import { cadastroController } from './controllers/cadastro.controller';
import { atendimentoController } from './controllers/atendimento.controller';
import { filaController } from './controllers/fila.controller';
import { operadorController } from './controllers/operador.controller';

export interface HttpDeps {
  service: TicketService;
  queries: QueueQueries;
  cadastros: CadastroService;
  dashboard: DashboardService;
  operadores: OperadorService;
  /** Início e fim do dia de atendimento. */
  dia: DiaService;
  /** Middleware de sessão (cookie + Postgres). */
  sessao: express.RequestHandler;
  /** Função de saúde: deve lançar erro se o banco não responder. */
  checkDatabase: () => Promise<void>;
}

// Páginas do frontend (monorepo: frontend/public). De backend/dist/src/http, quatro níveis acima é a
// raiz do repositório. FRONTEND_DIR permite apontar para outra pasta (por exemplo, em outro deploy).
const FRONTEND_DIR = process.env.FRONTEND_DIR
  ? path.resolve(process.env.FRONTEND_DIR)
  : path.resolve(__dirname, '../../../../frontend/public');
const pub = (p: string) => path.resolve(FRONTEND_DIR, p);

/**
 * Monta a aplicação HTTP.
 * Acesso por papel:
 *   - públicas: totem (emitir senha), TV (painel), login, saúde;
 *   - qualquer operador logado: consultas de filas, senhas e cadastros (leitura);
 *   - RECEPCAO / TRIAGEM / MEDICO: ações do próprio fluxo (ADMIN também atua nas filas);
 *   - ADMIN: cadastros, operadores e painel gerencial.
 */
export function createHttpApp(deps: HttpDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(express.json({ limit: '10kb' }));
  app.use(deps.sessao);

  const { exigirLogin, exigirPapel, carregarSessao } = criarGuardas(deps.operadores);
  // Operador em pausa não chama pacientes (pode finalizar o que já está em andamento)
  const semPausa = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessao = req.sessao ?? (await carregarSessao(req));
      if (sessao?.pausado) {
        res.status(409).json({
          error: { code: 'EM_PAUSA', message: 'Você está em pausa. Retome o atendimento para chamar pacientes.' },
        });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
  const atendimento = atendimentoController(deps.service);
  const filas = filaController(deps.queries);
  const cadastros = cadastroController(deps.cadastros);
  const operadores = operadorController(deps.operadores);

  // --- páginas estáticas ---------------------------------------------------
  app.use('/totem', express.static(pub('totem')));
  app.use('/tv', express.static(pub('tv')));
  app.use('/assets', express.static(pub('assets')));
  app.use('/login', express.static(pub('login')));
  app.use('/operador', express.static(pub('operador')));
  app.use('/cadastros', express.static(pub('cadastros')));
  app.use('/dashboard', express.static(pub('dashboard')));

  // --- saúde e índice ----------------------------------------------------------
  app.get('/healthz', async (_req, res) => {
    try {
      await deps.checkDatabase();
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // Página inicial do sistema
  app.get('/', (_req, res) => {
    res.sendFile(pub('inicio/index.html'));
  });

  // Índice das rotas da API (JSON)
  app.get('/api', (_req, res) => {
    res.json({
      servico: 'fila-atendimento',
      autenticacao: 'Operadores entram em /login. As ações exigem login e o perfil correto.',
      rotas: {
        'POST /api/auth/login': 'entrar (body: usuario, senha)',
        'POST /api/auth/logout': 'sair',
        'GET /api/auth/eu': 'operador logado',
        'POST /api/tickets': 'totem: emitir senha (público)',
        'POST /api/recepcao/chamar': 'recepção: chamar próximo (body: guicheId)',
        'POST /api/tickets/:id/cadastro': 'recepção: cadastrar paciente',
        'POST /api/tickets/:id/voltar-recepcao': 'recepção: paciente não compareceu',
        'POST /api/triagem/chamar': 'triagem: chamar próximo',
        'POST /api/tickets/:id/triagem': 'triagem: definir prioridade (body: prioridade)',
        'POST /api/tickets/:id/voltar-triagem': 'triagem: devolver paciente à fila',
        'POST /api/medico/chamar': 'médico: chamar próximo (o médico é o do seu login)',
        'POST /api/tickets/:id/finalizar': 'médico: encerrar atendimento',
        'POST /api/tickets/:id/cancelar': 'recepção/triagem/admin: cancelar',
        'GET /api/tickets/:id': 'consultar senha',
        'GET /api/filas': 'foto das filas',
        'GET /api/fila-medica': 'fila médica na ordem de atendimento',
        'GET /api/dashboard': 'admin: indicadores',
        'GET /api/operadores': 'admin: operadores',
        'GET /healthz': 'saúde do serviço',
      },
    });
  });

  // --- autenticação --------------------------------------------------------------
  const limiteLogin = rateLimit({
    windowMs: 15 * 60 * 1000,
    // conta só as tentativas erradas: um login correto não consome a cota
    skipSuccessfulRequests: true,
    limit: 15,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'MUITAS_TENTATIVAS', message: 'Muitas tentativas de login. Aguarde alguns minutos.' } },
  });
  app.post('/api/auth/login', limiteLogin, operadores.login);
  app.post('/api/auth/logout', operadores.logout);
  // pausa do próprio operador (qualquer perfil logado)
  app.post('/api/auth/pausa', exigirLogin, operadores.pausar);
  app.delete('/api/auth/pausa', exigirLogin, operadores.retomar);
  app.get('/api/auth/eu', operadores.eu);

  // --- totem e TV (dispositivos de sala) ------------------------------------------
  // o totem só emite senhas com o dia de atendimento aberto ("início do dia")
  app.post(
    '/api/tickets',
    async (_req: Request, _res: Response, next: NextFunction) => {
      try {
        if (!(await deps.dia.estaAberto())) {
          throw new ConflictError('O atendimento de hoje ainda não foi iniciado. Procure a recepção.');
        }
        next();
      } catch (err) {
        next(err);
      }
    },
    atendimento.emitirTicket,
  );

  // --- leitura: qualquer operador logado ------------------------------------------
  app.get('/api/guiches', exigirLogin, cadastros.listarGuiches);
  app.get('/api/salas', exigirLogin, cadastros.listarSalas);
  app.get('/api/medicos', exigirLogin, cadastros.listarMedicos);
  app.get('/api/especialidades', exigirLogin, cadastros.listarEspecialidades);
  app.get('/api/tickets/:id', exigirLogin, atendimento.consultarTicket);
  app.get('/api/tickets/:id/historico', exigirLogin, atendimento.historico);
  app.get('/api/filas', exigirLogin, filas.filas);
  app.get('/api/fila-medica', exigirLogin, filas.filaMedica);

  // --- recepção (ADMIN também atua) -----------------------------------------------
  const recepcao = exigirPapel('RECEPCAO', 'ADMIN');
  app.get('/api/recepcao/atual', recepcao, atendimento.atualRecepcao);
  app.post('/api/recepcao/chamar', recepcao, semPausa, atendimento.chamarRecepcao);
  app.post('/api/tickets/:id/cadastro', recepcao, atendimento.cadastrarPaciente);
  // recepção: preenche o formulário com os dados de um paciente já cadastrado.
  // POST com o CPF no corpo: o CPF não vai para a URL (logs, histórico do navegador).
  app.post('/api/pacientes/busca', recepcao, atendimento.buscarPaciente);
  app.post('/api/tickets/:id/voltar-recepcao', recepcao, atendimento.voltarRecepcao);

  // --- triagem (ADMIN também atua) -------------------------------------------------
  const triagem = exigirPapel('TRIAGEM', 'ADMIN');
  app.post('/api/triagem/chamar', triagem, semPausa, atendimento.chamarTriagem);
  app.post('/api/tickets/:id/triagem', triagem, atendimento.concluirTriagem);
  app.post('/api/tickets/:id/voltar-triagem', triagem, atendimento.voltarTriagem);

  // --- médico: só o próprio atendimento ---------------------------------------------
  const medico = exigirPapel('MEDICO');
  app.get('/api/medico/atual', medico, atendimento.atualMedico);
  app.post('/api/medico/chamar', medico, semPausa, atendimento.chamarMedico);
  // Sala de emergência (vermelho): fora da fila comum
  app.post('/api/emergencia/chamar', medico, semPausa, atendimento.chamarEmergencia);
  app.post('/api/tickets/:id/finalizar', medico, atendimento.finalizarAtendimento);

  // --- cancelamento: recepção, triagem e admin --------------------------------------
  app.post('/api/tickets/:id/cancelar', exigirPapel('RECEPCAO', 'TRIAGEM', 'ADMIN'), atendimento.cancelar);

  // --- administração ---------------------------------------------------------------
  const admin = exigirPapel('ADMIN');
  app.get('/api/dashboard', admin, async (_req, res) => {
    res.json(await deps.dashboard.resumo());
  });
  // início e fim do dia de atendimento (o histórico das senhas é mantido)
  app.get('/api/dia', admin, async (_req, res) => {
    res.json(await deps.dia.atual());
  });
  app.post('/api/dia/iniciar', admin, async (req, res) => {
    res.status(201).json(await deps.dia.iniciar(req.sessao?.usuario ?? 'sistema'));
  });
  app.post('/api/dia/encerrar', admin, async (req, res) => {
    res.json(await deps.dia.encerrar(req.sessao?.usuario ?? 'sistema'));
  });
  app.post('/api/guiches', admin, cadastros.criarGuiche);
  app.patch('/api/guiches/:id', admin, cadastros.atualizarGuiche);
  app.post('/api/salas', admin, cadastros.criarSala);
  app.patch('/api/salas/:id', admin, cadastros.atualizarSala);
  app.delete('/api/guiches/:id', admin, cadastros.removerGuiche);
  app.delete('/api/salas/:id', admin, cadastros.removerSala);
  app.delete('/api/medicos/:id', admin, cadastros.removerMedico);
  app.post('/api/especialidades', admin, cadastros.criarEspecialidade);
  app.patch('/api/especialidades/:id', admin, cadastros.atualizarEspecialidade);
  app.delete('/api/especialidades/:id', admin, cadastros.removerEspecialidade);
  app.delete('/api/operadores/:id', admin, operadores.remover);
  app.post('/api/medicos', admin, cadastros.criarMedico);
  app.patch('/api/medicos/:id', admin, cadastros.atualizarMedico);
  app.get('/api/operadores', admin, operadores.listar);
  app.post('/api/operadores', admin, operadores.criar);
  app.patch('/api/operadores/:id', admin, operadores.atualizar);

  // --- fim: rota inexistente e erros -----------------------------------------------
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rota não encontrada' } });
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: err.issues[0]?.message ?? 'entrada inválida' } });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: { code: 'INVALID_JSON', message: 'JSON inválido' } });
      return;
    }
    console.error('[http] erro não tratado:', err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Erro interno do servidor' } });
  });

  return app;
}
