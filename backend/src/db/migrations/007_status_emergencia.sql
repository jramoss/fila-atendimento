-- Novos estados da emergência. Arquivo separado: o PostgreSQL só aceita usar um valor de enum
-- recém-criado em outra transação.
ALTER TYPE ticket_status ADD VALUE IF NOT EXISTS 'AGUARDANDO_EMERGENCIA';
ALTER TYPE ticket_status ADD VALUE IF NOT EXISTS 'EM_EMERGENCIA';
