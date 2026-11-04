-- Cada médico atende em uma sala (consultório). A TV mostra a sala na chamada.
ALTER TABLE doctors ADD COLUMN sala_id UUID REFERENCES salas(id);
ALTER TABLE doctors ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE doctors ADD CONSTRAINT doctors_name_tamanho CHECK (length(name) BETWEEN 2 AND 80);
