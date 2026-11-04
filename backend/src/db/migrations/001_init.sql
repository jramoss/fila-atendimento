-- Esquema inicial da fila de atendimento.
-- Convenções:
--   * chaves primárias UUID (gen_random_uuid(), nativo no PostgreSQL 13+)
--   * enums para status e prioridade. A ORDEM de declaração de priority_level define a precedência
--     na fila médica (EMERGENCIA é a primeira), então ORDER BY priority já respeita a regra de gravidade.
--   * timestamps para auditoria e para as duas regras de ordenação (chegada na recepção e entrada na fila médica)

CREATE TYPE ticket_status AS ENUM (
  'AGUARDANDO_RECEPCAO',
  'EM_RECEPCAO',
  'AGUARDANDO_TRIAGEM',
  'EM_TRIAGEM',
  'AGUARDANDO_MEDICO',
  'EM_ATENDIMENTO',
  'FINALIZADO',
  'CANCELADO'
);

-- Ordem importa: do mais grave para o menos grave.
CREATE TYPE priority_level AS ENUM (
  'EMERGENCIA',
  'MUITO_URGENTE',
  'URGENTE',
  'POUCO_URGENTE',
  'NAO_URGENTE'
);

-- Números sequenciais dos tickets (T-101, T-102, ...).
CREATE SEQUENCE ticket_number_seq START WITH 101;

CREATE TABLE guiches (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        TEXT NOT NULL UNIQUE,           -- ex.: "1", "2" (número exibido na TV)
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE doctors (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  crm         TEXT UNIQUE,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE patients (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cpf         CHAR(11) NOT NULL UNIQUE CHECK (cpf ~ '^[0-9]{11}$'),
  name        TEXT NOT NULL,
  birth_date  DATE,
  phone       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tickets (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number                   INTEGER NOT NULL UNIQUE DEFAULT nextval('ticket_number_seq'),
  status                   ticket_status NOT NULL DEFAULT 'AGUARDANDO_RECEPCAO',
  priority                 priority_level,                 -- definida na triagem
  patient_id               UUID REFERENCES patients(id),   -- vinculado no cadastro (mesmo ticket)
  guiche_id                UUID REFERENCES guiches(id),
  doctor_id                UUID REFERENCES doctors(id),
  version                  INTEGER NOT NULL DEFAULT 0,     -- controle de concorrência otimista

  -- timestamps do fluxo (auditoria e ordenação)
  issued_at                TIMESTAMPTZ NOT NULL DEFAULT now(),  -- retirada no totem
  reception_called_at      TIMESTAMPTZ,                         -- chamado pela recepção
  registered_at            TIMESTAMPTZ,                         -- cadastro concluído: chegada na fila de triagem
  triage_called_at         TIMESTAMPTZ,
  triaged_at               TIMESTAMPTZ,
  medical_queue_entered_at TIMESTAMPTZ,                         -- entrada na fila médica (desempate por chegada)
  medical_called_at        TIMESTAMPTZ,
  finished_at              TIMESTAMPTZ,
  cancelled_at             TIMESTAMPTZ,
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Invariantes do fluxo: não é possível estar numa etapa sem os dados dessa etapa
  CONSTRAINT tickets_patient_required CHECK (
    status NOT IN ('AGUARDANDO_TRIAGEM','EM_TRIAGEM','AGUARDANDO_MEDICO','EM_ATENDIMENTO','FINALIZADO')
    OR patient_id IS NOT NULL
  ),
  CONSTRAINT tickets_priority_required CHECK (
    status NOT IN ('AGUARDANDO_MEDICO','EM_ATENDIMENTO','FINALIZADO')
    OR priority IS NOT NULL
  ),
  CONSTRAINT tickets_medical_entry_required CHECK (
    status NOT IN ('AGUARDANDO_MEDICO','EM_ATENDIMENTO','FINALIZADO')
    OR medical_queue_entered_at IS NOT NULL
  ),
  CONSTRAINT tickets_doctor_required CHECK (
    status NOT IN ('EM_ATENDIMENTO','FINALIZADO') OR doctor_id IS NOT NULL
  )
);

-- Índices parciais: cada fila lê só as linhas que interessam, na ordem em que são consumidas.
-- Fila da recepção: menor número primeiro.
CREATE INDEX tickets_reception_queue_idx
  ON tickets (number)
  WHERE status = 'AGUARDANDO_RECEPCAO';

-- Fila de triagem: ordem de chegada na recepção (registered_at), desempate pelo número.
CREATE INDEX tickets_triage_queue_idx
  ON tickets (registered_at, number)
  WHERE status = 'AGUARDANDO_TRIAGEM';

-- Fila médica: prioridade (gravidade), depois entrada na fila, depois número.
CREATE INDEX tickets_medical_queue_idx
  ON tickets (priority, medical_queue_entered_at, number)
  WHERE status = 'AGUARDANDO_MEDICO';

-- Histórico imutável de transições (auditoria).
CREATE TABLE ticket_events (
  id           BIGSERIAL PRIMARY KEY,
  ticket_id    UUID NOT NULL REFERENCES tickets(id),
  from_status  ticket_status,
  to_status    ticket_status NOT NULL,
  actor        TEXT NOT NULL DEFAULT 'sistema',
  payload      JSONB,
  occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ticket_events_ticket_idx ON ticket_events (ticket_id, occurred_at);
