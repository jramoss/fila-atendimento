-- Um ticket em atendimento na recepção precisa estar vinculado a um guichê.
-- Sem isso, a regra "um guichê, um paciente chamado" deixaria de enxergar o ticket.
ALTER TABLE tickets
  ADD CONSTRAINT tickets_guiche_required CHECK (
    status <> 'EM_RECEPCAO' OR guiche_id IS NOT NULL
  );
