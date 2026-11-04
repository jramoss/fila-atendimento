-- Triagem completa: emergência em sala própria, preferenciais e especialidades.
-- (os novos status estão em 007_status_emergencia.sql)

-- Especialidades (fila médica é por especialidade).
CREATE TABLE especialidades (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo      TEXT NOT NULL UNIQUE CHECK (length(codigo) BETWEEN 1 AND 20),
  nome        TEXT NOT NULL CHECK (length(nome) BETWEEN 2 AND 80),
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO especialidades (codigo, nome) VALUES
  ('CLIN', 'Clínica geral'),
  ('PED', 'Pediatria'),
  ('ORT', 'Ortopedia'),
  ('GIN', 'Ginecologia');

ALTER TABLE doctors ADD COLUMN especialidade_id UUID REFERENCES especialidades(id);
UPDATE doctors SET especialidade_id = (SELECT id FROM especialidades WHERE codigo = 'CLIN')
 WHERE especialidade_id IS NULL;

-- Preferencial (idoso, gestante, lactante, PCD, autista): desempata dentro da mesma cor.
ALTER TABLE tickets ADD COLUMN preferencial BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tickets ADD COLUMN especialidade_id UUID REFERENCES especialidades(id);

-- Pacientes já na fila médica antes desta migração recebem a clínica geral.
UPDATE tickets SET especialidade_id = (SELECT id FROM especialidades WHERE codigo = 'CLIN')
 WHERE especialidade_id IS NULL AND status IN ('AGUARDANDO_MEDICO', 'EM_ATENDIMENTO');

ALTER TABLE tickets ADD CONSTRAINT tickets_especialidade_required CHECK (
  status NOT IN ('AGUARDANDO_MEDICO', 'EM_ATENDIMENTO') OR especialidade_id IS NOT NULL
);

-- Índices: a fila de cada médico é por especialidade, depois gravidade, preferencial e chegada.
DROP INDEX IF EXISTS tickets_medical_queue_idx;
CREATE INDEX tickets_medical_queue_idx
  ON tickets (especialidade_id, priority, preferencial DESC, medical_queue_entered_at, number)
  WHERE status = 'AGUARDANDO_MEDICO';

CREATE INDEX tickets_emergency_queue_idx
  ON tickets (triaged_at, number)
  WHERE status = 'AGUARDANDO_EMERGENCIA';
