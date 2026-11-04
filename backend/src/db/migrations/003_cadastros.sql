-- Cadastro de salas e nomes de guichês.
-- Os guichês já existem (tabela guiches, com code e active). Aqui acrescentamos um nome descritivo.

ALTER TABLE guiches ADD COLUMN nome TEXT;
ALTER TABLE guiches ADD CONSTRAINT guiches_code_formato CHECK (length(code) BETWEEN 1 AND 20);

CREATE TABLE salas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo      TEXT NOT NULL UNIQUE CHECK (length(codigo) BETWEEN 1 AND 20),
  nome        TEXT NOT NULL CHECK (length(nome) BETWEEN 1 AND 80),
  tipo        TEXT NOT NULL CHECK (tipo IN ('TRIAGEM', 'CONSULTORIO', 'OUTRA')),
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
