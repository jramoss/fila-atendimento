-- Dia de atendimento: "início do dia" abre o registro, "fim do dia" encerra os atendimentos em
-- aberto e fecha o registro. Senhas e eventos NUNCA são apagados: o histórico fica para consulta.

CREATE TABLE dias_atendimento (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
  iniciado_por   TEXT NOT NULL,
  encerrado_em   TIMESTAMPTZ,
  encerrado_por  TEXT,
  CONSTRAINT dias_encerramento_coerente CHECK (encerrado_em IS NULL OR encerrado_em >= iniciado_em)
);

-- no máximo um dia aberto por vez
CREATE UNIQUE INDEX dias_um_aberto ON dias_atendimento ((encerrado_em IS NULL)) WHERE encerrado_em IS NULL;
