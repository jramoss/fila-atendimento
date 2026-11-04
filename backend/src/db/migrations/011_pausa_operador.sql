-- Pausa do operador: o operador marca que está em pausa (intervalo, almoço...). Enquanto estiver
-- em pausa, o servidor não deixa ele chamar pacientes. Só o estado atual é guardado aqui;
-- o histórico das chamadas continua nos eventos dos tickets.

ALTER TABLE operadores ADD COLUMN pausado_em TIMESTAMPTZ;
ALTER TABLE operadores ADD COLUMN motivo_pausa TEXT;
ALTER TABLE operadores ADD CONSTRAINT operadores_pausa_coerente CHECK (
  (pausado_em IS NULL AND motivo_pausa IS NULL)
  OR (pausado_em IS NOT NULL AND motivo_pausa IN ('INTERVALO', 'ALMOCO', 'REUNIAO', 'TREINAMENTO', 'OUTRO'))
);
