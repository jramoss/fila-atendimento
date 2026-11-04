-- Novos tipos de sala: medicação e administrativo.
-- A restrição antiga era criada sem nome explícito; recriamos a lista completa de tipos.
ALTER TABLE salas DROP CONSTRAINT IF EXISTS salas_tipo_check;
ALTER TABLE salas ADD CONSTRAINT salas_tipo_check
  CHECK (tipo IN ('TRIAGEM', 'CONSULTORIO', 'MEDICACAO', 'ADMINISTRATIVO', 'OUTRA'));
