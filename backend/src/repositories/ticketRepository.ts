import type { Pool, PoolClient } from 'pg';
import type { PriorityLevel } from '../domain/priority';
import type { TicketStatus } from '../domain/status';

/** Aceita o pool (leitura) ou um cliente dentro de transação (escrita). */
export type Db = Pool | PoolClient;

export interface TicketRow {
  id: string;
  number: number;
  status: TicketStatus;
  priority: PriorityLevel | null;
  patient_id: string | null;
  guiche_id: string | null;
  doctor_id: string | null;
  especialidade_id: string | null;
  preferencial: boolean;
  version: number;
  issued_at: Date;
  reception_called_at: Date | null;
  registered_at: Date | null;
  triage_called_at: Date | null;
  triaged_at: Date | null;
  medical_queue_entered_at: Date | null;
  medical_called_at: Date | null;
  finished_at: Date | null;
  cancelled_at: Date | null;
}

export interface PatientRow {
  id: string;
  cpf: string;
  name: string;
  birth_date: Date | null;
  phone: string | null;
}

/** Colunas que o domínio pode alterar em um ticket. Whitelist: nunca vem direto do usuário. */
const UPDATABLE_COLUMNS = [
  'priority',
  'patient_id',
  'guiche_id',
  'doctor_id',
  'reception_called_at',
  'registered_at',
  'triage_called_at',
  'triaged_at',
  'medical_queue_entered_at',
  'medical_called_at',
  'finished_at',
  'cancelled_at',
  'especialidade_id',
] as const;
export type UpdatableColumn = (typeof UPDATABLE_COLUMNS)[number];

/**
 * Ordem de cada fila. Os textos vêm desta tabela fixa (não de entrada do usuário),
 * e cada um tem um índice parcial correspondente na migração.
 */
export const QUEUE_ORDER: Partial<Record<TicketStatus, string>> = {
  AGUARDANDO_RECEPCAO: 'number',
  AGUARDANDO_TRIAGEM: 'registered_at, number',
  // Enum priority_level ordena pela declaração: EMERGENCIA primeiro.
  AGUARDANDO_MEDICO: 'priority, preferencial DESC, medical_queue_entered_at, number',
  AGUARDANDO_EMERGENCIA: 'triaged_at, number',
  EM_ATENDIMENTO: 'medical_called_at, number',
};

const SELECT_TICKET = 'SELECT * FROM tickets';

export async function insertTicket(db: Db, preferencial = false): Promise<TicketRow> {
  const { rows } = await db.query<TicketRow>(
    `INSERT INTO tickets (preferencial) VALUES ($1) RETURNING *`,
    [preferencial],
  );
  return rows[0];
}

export async function findTicketById(db: Db, id: string): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow>(`${SELECT_TICKET} WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/** Trava a linha do ticket até o fim da transação (evita atualização concorrente). */
export async function lockTicketById(db: Db, id: string): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow>(`${SELECT_TICKET} WHERE id = $1 FOR UPDATE`, [id]);
  return rows[0] ?? null;
}

/**
 * Próximo da recepção (menor número). SKIP LOCKED: se outro guichê já travou o ticket,
 * pega o seguinte, sem esperar.
 */
export async function lockNextReception(db: Db): Promise<TicketRow | null> {
  return lockNext(db, 'AGUARDANDO_RECEPCAO', 'number');
}

/** Próximo da triagem: ordem estrita de chegada na recepção. */
export async function lockNextTriage(db: Db): Promise<TicketRow | null> {
  return lockNext(db, 'AGUARDANDO_TRIAGEM', 'registered_at, number');
}

/**
 * Próximo da fila médica do médico, na especialidade dele.
 * Ordem: gravidade, preferencial (idoso, gestante, PCD...), chegada na fila, número.
 * O índice tickets_medical_queue_idx atende esta consulta.
 */
export async function lockNextMedical(db: Db, especialidadeId: string): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow>(
    `${SELECT_TICKET}
      WHERE status = 'AGUARDANDO_MEDICO' AND especialidade_id = $1
      ORDER BY priority, preferencial DESC, medical_queue_entered_at, number
      LIMIT 1
      FOR UPDATE SKIP LOCKED`,
    [especialidadeId],
  );
  return rows[0] ?? null;
}

/** Próximo da emergência (vermelho): ordem de chegada à triagem. */
export async function lockNextEmergency(db: Db): Promise<TicketRow | null> {
  return lockNext(db, 'AGUARDANDO_EMERGENCIA', 'triaged_at, number');
}

async function lockNext(db: Db, status: TicketStatus, order: string): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow>(
    `${SELECT_TICKET}
      WHERE status = $1
      ORDER BY ${order}
      LIMIT 1
      FOR UPDATE SKIP LOCKED`,
    [status],
  );
  return rows[0] ?? null;
}

/**
 * Altera o status e as colunas indicadas, incrementando a versão.
 * Usa controle otimista: só atualiza se a versão ainda for a esperada.
 */
export async function updateTicketStatus(
  db: Db,
  id: string,
  expectedVersion: number,
  to: TicketStatus,
  columns: Partial<Record<UpdatableColumn, unknown>> = {},
): Promise<TicketRow> {
  const values: unknown[] = [id, expectedVersion, to];
  const sets = ['status = $3', 'version = version + 1', 'updated_at = now()'];

  for (const [column, value] of Object.entries(columns)) {
    if (!(UPDATABLE_COLUMNS as readonly string[]).includes(column)) {
      throw new Error(`Coluna não permitida na atualização: ${column}`);
    }
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  }

  const { rows } = await db.query<TicketRow>(
    `UPDATE tickets SET ${sets.join(', ')}
      WHERE id = $1 AND version = $2
      RETURNING *`,
    values,
  );
  if (!rows[0]) {
    throw new Error('CONCURRENT_UPDATE');
  }
  return rows[0];
}

export async function insertEvent(
  db: Db,
  event: {
    ticketId: string;
    from: TicketStatus | null;
    to: TicketStatus;
    actor: string;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO ticket_events (ticket_id, from_status, to_status, actor, payload)
     VALUES ($1, $2, $3, $4, $5)`,
    [event.ticketId, event.from, event.to, event.actor, event.payload ?? null],
  );
}

export async function listEvents(
  db: Db,
  ticketId: string,
): Promise<
  Array<{ from_status: string | null; to_status: string; actor: string; occurred_at: Date }>
> {
  const { rows } = await db.query(
    `SELECT from_status, to_status, actor, occurred_at
       FROM ticket_events WHERE ticket_id = $1 ORDER BY occurred_at, id`,
    [ticketId],
  );
  return rows;
}

/** Lista uma fila na ordem de atendimento correspondente. */
export async function listQueue(db: Db, status: TicketStatus, limit: number): Promise<TicketRow[]> {
  const order = QUEUE_ORDER[status] ?? 'number';
  const { rows } = await db.query<TicketRow>(
    `${SELECT_TICKET} WHERE status = $1 ORDER BY ${order} LIMIT $2`,
    [status, limit],
  );
  return rows;
}

export async function countByStatus(db: Db): Promise<Record<string, number>> {
  const { rows } = await db.query<{ status: string; total: number }>(
    `SELECT status, count(*)::int AS total FROM tickets
      WHERE status IN ('AGUARDANDO_RECEPCAO','EM_RECEPCAO','AGUARDANDO_TRIAGEM','EM_TRIAGEM','AGUARDANDO_MEDICO','EM_ATENDIMENTO')
      GROUP BY status`,
  );
  return Object.fromEntries(rows.map((r) => [r.status, r.total]));
}

export async function upsertPatient(
  db: Db,
  p: { cpf: string; name: string; birthDate: string | null; phone: string | null },
): Promise<PatientRow> {
  const { rows } = await db.query<PatientRow>(
    `INSERT INTO patients (cpf, name, birth_date, phone)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (cpf) DO UPDATE
        SET name = EXCLUDED.name,
            birth_date = COALESCE(EXCLUDED.birth_date, patients.birth_date),
            phone = COALESCE(EXCLUDED.phone, patients.phone),
            updated_at = now()
     RETURNING id, cpf, name, birth_date, phone`,
    [p.cpf, p.name, p.birthDate, p.phone],
  );
  return rows[0];
}

/** Ticket que o guichê está atendendo agora (EM_RECEPCAO), se houver. */
export async function findOpenReceptionTicket(db: Db, guicheId: string): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow>(
    `SELECT * FROM tickets WHERE guiche_id = $1 AND status = 'EM_RECEPCAO' LIMIT 1`,
    [guicheId],
  );
  return rows[0] ?? null;
}

/** Ticket que o médico está atendendo agora (EM_ATENDIMENTO), se houver. */
export async function findOpenMedicalTicket(db: Db, doctorId: string): Promise<TicketRow | null> {
  const { rows } = await db.query<TicketRow>(
    `SELECT * FROM tickets WHERE doctor_id = $1 AND status = 'EM_ATENDIMENTO' LIMIT 1`,
    [doctorId],
  );
  return rows[0] ?? null;
}

/** Verifica se o paciente já tem outro atendimento em andamento (não finalizado/cancelado). */
export async function hasActiveTicketForPatient(
  db: Db,
  patientId: string,
  exceptTicketId: string,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM tickets
      WHERE patient_id = $1 AND id <> $2
        AND status NOT IN ('FINALIZADO','CANCELADO')
      LIMIT 1`,
    [patientId, exceptTicketId],
  );
  return rows.length > 0;
}

/** Verifica se o guichê já está atendendo um ticket chamado (EM_RECEPCAO). */
export async function guicheHasOpenCall(db: Db, guicheId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM tickets WHERE guiche_id = $1 AND status = 'EM_RECEPCAO' LIMIT 1`,
    [guicheId],
  );
  return rows.length > 0;
}

/**
 * Trava a linha do guichê até o fim da transação. Duas chamadas simultâneas do mesmo guichê
 * ficam em fila aqui, então só uma consegue ver "sem chamado aberto" e abrir um ticket.
 */
export async function lockGuicheById(
  db: Db,
  id: string,
): Promise<{ id: string; code: string; active: boolean } | null> {
  const { rows } = await db.query(`SELECT id, code, active FROM guiches WHERE id = $1 FOR UPDATE`, [id]);
  return rows[0] ?? null;
}

export async function findGuicheById(db: Db, id: string): Promise<{ id: string; code: string; active: boolean } | null> {
  const { rows } = await db.query(`SELECT id, code, active FROM guiches WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function findDoctorById(
  db: Db,
  id: string,
): Promise<{
  id: string;
  name: string;
  active: boolean;
  sala_nome: string | null;
  especialidade_id: string | null;
} | null> {
  const { rows } = await db.query(
    `SELECT d.id, d.name, d.active, d.especialidade_id, s.nome AS sala_nome
       FROM doctors d LEFT JOIN salas s ON s.id = d.sala_id
      WHERE d.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Fila médica na ordem de atendimento; com especialidade, só a fila dela. */
export async function listMedicalQueue(db: Db, especialidadeId: string | null, limit: number): Promise<TicketRow[]> {
  const params: unknown[] = [limit];
  let filtro = "status = 'AGUARDANDO_MEDICO'";
  if (especialidadeId) {
    params.push(especialidadeId);
    filtro += ' AND especialidade_id = $2';
  }
  const { rows } = await db.query<TicketRow>(
    `SELECT * FROM tickets WHERE ${filtro}
      ORDER BY priority, preferencial DESC, medical_queue_entered_at, number
      LIMIT $1`,
    params,
  );
  return rows;
}
