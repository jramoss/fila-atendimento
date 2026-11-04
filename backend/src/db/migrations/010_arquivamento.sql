-- Arquivamento: cadastro com histórico de atendimentos não é apagado. Ele sai das listas e das
-- telas de atendimento, mas as senhas e os eventos que o referenciam continuam no banco.

ALTER TABLE guiches ADD COLUMN arquivado_em TIMESTAMPTZ;
ALTER TABLE salas ADD COLUMN arquivado_em TIMESTAMPTZ;
ALTER TABLE doctors ADD COLUMN arquivado_em TIMESTAMPTZ;
ALTER TABLE especialidades ADD COLUMN arquivado_em TIMESTAMPTZ;
