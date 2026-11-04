import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { EventBus, DomainEvent } from '../events/bus';
import { FilaSnapshot, QueueQueries, QueueSection } from '../services/queueQueries';

/**
 * Nomes dos eventos enviados aos clientes (painéis web e TV da sala de espera).
 *   ticket_chamado   -> um paciente foi chamado (recepção, triagem ou médico). Mostrar na TV.
 *   atualizar_filas  -> foto atualizada das filas. Atualizar todos os painéis.
 */
export const EVENTO_TICKET_CHAMADO = 'ticket_chamado';
export const EVENTO_ATUALIZAR_FILAS = 'atualizar_filas';
/** Triagem classificou o paciente como vermelho: alerta na TV e nos painéis da emergência. */
export const EVENTO_ALERTA_EMERGENCIA = 'alerta_emergencia';
/** Início ou fim do dia de atendimento: a TV zera as chamadas ao receber o fim. */
export const EVENTO_DIA_MUDOU = 'dia_mudou';

/**
 * O que sai pelo socket é público (qualquer cliente conectado recebe). Por isso leva só o que a TV
 * mostra: número, rótulo, status e horários. Prioridade clínica, paciente e médico ficam fora.
 * A API de staff (/api/filas, /api/fila-medica) continua com os dados completos.
 */
function paraTV(snapshot: FilaSnapshot): FilaSnapshot {
  const secao = (s: QueueSection): QueueSection => ({
    total: s.total,
    itens: s.itens.map((t) => ({
      id: t.id,
      number: t.number,
      label: t.label,
      status: t.status,
      priority: null,
      patientId: null,
      guicheId: null,
      doctorId: null,
      especialidadeId: null,
      preferencial: t.preferencial,
      version: t.version,
      issuedAt: t.issuedAt,
      registeredAt: t.registeredAt,
      medicalQueueEnteredAt: null,
      medicalCalledAt: null,
      finishedAt: null,
    })),
  });
  return {
    geradoEm: snapshot.geradoEm,
    filas: {
      recepcao: secao(snapshot.filas.recepcao),
      triagem: secao(snapshot.filas.triagem),
      medica: secao(snapshot.filas.medica),
      emergencia: secao(snapshot.filas.emergencia),
      atendimento: secao(snapshot.filas.atendimento),
    },
  };
}

export interface RealtimeOptions {
  corsOrigin: string;
  debounceMs: number;
}

export interface Realtime {
  io: Server;
  close(): Promise<void>;
}

/**
 * Liga o barramento de domínio aos clientes em tempo real.
 * - Cada chamada vira um `ticket_chamado` para todos os clientes (a TV filtra pela sala).
 * - Qualquer mudança de estado dispara um `atualizar_filas` com a foto atual das filas.
 *   Várias mudanças em sequência viram uma única foto (debounce), para não sobrecarregar o banco.
 */
export function attachRealtime(
  server: HttpServer,
  bus: EventBus,
  queries: QueueQueries,
  opts: RealtimeOptions,
): Realtime {
  const origins = opts.corsOrigin === '*' ? '*' : opts.corsOrigin.split(',').map((o) => o.trim());
  const io = new Server(server, {
    path: '/socket.io',
    cors: { origin: origins },
  });

  let timer: NodeJS.Timeout | null = null;

  // Cada foto recebe um número. Se uma consulta mais lenta terminar depois de outra mais nova,
  // ela é descartada: a TV nunca volta a mostrar um estado antigo.
  let requested = 0;
  let lastSent = 0;

  const broadcastSnapshot = async (): Promise<void> => {
    const mine = ++requested;
    try {
      const snapshot = await queries.snapshot();
      if (mine < lastSent) return;
      lastSent = mine;
      io.emit(EVENTO_ATUALIZAR_FILAS, paraTV(snapshot));
    } catch (err) {
      console.error('[realtime] falha ao montar a foto das filas:', (err as Error).message);
    }
  };

  const scheduleSnapshot = (): void => {
    if (timer) return; // já existe uma atualização agendada: ela cobrirá esta mudança também
    timer = setTimeout(() => {
      timer = null;
      void broadcastSnapshot();
    }, opts.debounceMs);
  };

  const unsubscribe = bus.subscribe((event: DomainEvent) => {
    if (event.type === 'dia.mudou') {
      io.emit(EVENTO_DIA_MUDOU, { aberto: event.aberto, at: event.at.toISOString() });
    }
    if (event.type === 'alerta.emergencia') {
      // alerta vermelho: TV e painéis piscam (sem dados clínicos)
      io.emit(EVENTO_ALERTA_EMERGENCIA, { ticket: event.label, at: event.at.toISOString() });
    }
    if (event.type === 'ticket.called') {
      io.emit(EVENTO_TICKET_CHAMADO, {
        ticket: event.label,
        sala: event.sala,
        guiche: event.guiche ?? null,
        medico: event.medico ?? null,
        local: event.local ?? null,
        chamadoEm: event.at.toISOString(),
      });
    }
    scheduleSnapshot();
  });

  io.on('connection', (socket) => {
    // Quem conecta (ex.: TV recarregada) recebe o estado atual sem esperar a próxima mudança.
    queries
      .snapshot()
      .then((snapshot) => socket.emit(EVENTO_ATUALIZAR_FILAS, paraTV(snapshot)))
      .catch((err) => console.error('[realtime] snapshot inicial falhou:', (err as Error).message));
  });

  return {
    io,
    close: () =>
      new Promise<void>((resolve) => {
        unsubscribe();
        if (timer) clearTimeout(timer);
        io.close(() => resolve());
      }),
  };
}
