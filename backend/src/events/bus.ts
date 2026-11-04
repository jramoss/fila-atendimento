import { EventEmitter } from 'events';
import type { PriorityLevel } from '../domain/priority';
import type { TicketStatus } from '../domain/status';

/** Salas de chamada: onde o paciente deve se dirigir. */
export type Sala = 'RECEPCAO' | 'TRIAGEM' | 'MEDICO' | 'EMERGENCIA';

/**
 * Eventos de domínio. São publicados só depois do COMMIT da transação,
 * então nenhum cliente recebe um evento de algo que não foi gravado.
 */
export type DomainEvent =
  | { type: 'ticket.issued'; ticketId: string; label: string; at: Date }
  /** Paciente vermelho (emergência) encaminhado: alerta para TV e painéis */
  | { type: 'alerta.emergencia'; ticketId: string; label: string; at: Date }
  /** Dia de atendimento aberto ou encerrado: a TV limpa as chamadas ao encerrar */
  | { type: 'dia.mudou'; aberto: boolean; at: Date }
  | {
      type: 'ticket.status_changed';
      ticketId: string;
      label: string;
      from: TicketStatus | null;
      to: TicketStatus;
      actor: string;
      at: Date;
    }
  | {
      type: 'ticket.called';
      ticketId: string;
      label: string;
      sala: Sala;
      guiche?: string;
      medico?: string;
      /** nome da sala/consultório do médico, quando cadastrado */
      local?: string;
      prioridade?: PriorityLevel;
      at: Date;
    };

type Handler = (event: DomainEvent) => void;

/**
 * Barramento em memória. Para várias instâncias do servidor, o mesmo contrato pode ser
 * implementado sobre LISTEN/NOTIFY do PostgreSQL ou um broker (ex.: Redis), sem mudar os serviços.
 */
export class EventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    // Vários módulos podem assinar; evita o aviso de limite padrão do EventEmitter.
    this.emitter.setMaxListeners(50);
  }

  /**
   * Entrega o evento a cada assinante. Um assinante que falhe não pode derrubar a operação
   * (que já foi gravada) nem impedir os demais de receber o evento.
   */
  publish(event: DomainEvent): void {
    for (const handler of this.emitter.listeners('event') as Handler[]) {
      try {
        handler(event);
      } catch (err) {
        console.error('[bus] assinante falhou ao processar', event.type, (err as Error).message);
      }
    }
  }

  subscribe(handler: Handler): () => void {
    this.emitter.on('event', handler);
    return () => this.emitter.off('event', handler);
  }
}
