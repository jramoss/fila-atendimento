import type { NextFunction, Request, Response } from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import type { Pool } from 'pg';
import { Papel } from '../repositories/operadorRepository';
import { OperadorService, Sessao } from '../services/operadorService';

declare module 'express-session' {
  interface SessionData {
    /** Só o identificador do operador fica na sessão. O perfil é recarregado a cada requisição. */
    operadorId?: string;
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      sessao?: Sessao;
    }
  }
}

export interface SessaoOpcoes {
  secret: string;
  secure: boolean;
  ttlMinutos: number;
}

/** Sessão em cookie httpOnly, guardada no Postgres. */
export function criarSessao(pool: Pool, opts: SessaoOpcoes) {
  const PgStore = connectPgSimple(session);
  return session({
    name: 'fila.sid',
    secret: opts.secret,
    resave: false,
    saveUninitialized: false,
    store: new PgStore({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: opts.secure,
      maxAge: opts.ttlMinutos * 60 * 1000,
    },
  });
}

/**
 * Guardas de rota. `carregarSessao` lê o operador a cada requisição: se ele foi
 * desativado, a sessão antiga deixa de valer na hora.
 */
export function criarGuardas(operadores: OperadorService) {
  async function carregarSessao(req: Request): Promise<Sessao | null> {
    if (req.sessao) return req.sessao;
    if (!req.session.operadorId) return null;
    const s = await operadores.sessaoAtual(req.session.operadorId);
    if (!s) {
      req.session.operadorId = undefined;
      return null;
    }
    req.sessao = s;
    return s;
  }

  /** Exige login. Responde 401 em JSON (a API nunca redireciona). */
  async function exigirLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (await carregarSessao(req)) return next();
      res.status(401).json({ error: { code: 'NAO_AUTENTICADO', message: 'Faça login para continuar.' } });
    } catch (err) {
      next(err);
    }
  }

  /** Exige login e um dos papéis informados. Responde 403 se o papel não basta. */
  function exigirPapel(...papeis: Papel[]) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const s = await carregarSessao(req);
        if (!s) {
          res.status(401).json({ error: { code: 'NAO_AUTENTICADO', message: 'Faça login para continuar.' } });
          return;
        }
        if (!papeis.includes(s.papel)) {
          res.status(403).json({ error: { code: 'SEM_PERMISSAO', message: 'Seu perfil não pode fazer esta ação.' } });
          return;
        }
        next();
      } catch (err) {
        next(err);
      }
    };
  }

  return { exigirLogin, exigirPapel, carregarSessao };
}
