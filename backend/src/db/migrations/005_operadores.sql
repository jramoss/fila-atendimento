-- Operadores do sistema: quem faz login e atua nos painéis.
-- O papel define o que cada um pode fazer. O médico é ligado ao seu cadastro de médico.

CREATE TYPE papel_operador AS ENUM ('ADMIN', 'RECEPCAO', 'TRIAGEM', 'MEDICO');

CREATE TABLE operadores (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario         TEXT NOT NULL UNIQUE CHECK (usuario ~ '^[a-z0-9._-]{3,30}$'),
  nome            TEXT NOT NULL CHECK (length(nome) BETWEEN 2 AND 80),
  papel           papel_operador NOT NULL,
  medico_id       UUID UNIQUE REFERENCES doctors(id),
  senha_salt      TEXT NOT NULL,
  senha_hash      TEXT NOT NULL,
  ativo           BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- médico precisa estar ligado a um cadastro de médico; os demais papéis não podem estar
  CONSTRAINT operadores_medico_papel CHECK ((papel = 'MEDICO') = (medico_id IS NOT NULL))
);
