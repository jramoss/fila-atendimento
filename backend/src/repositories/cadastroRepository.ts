import type { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

export interface GuicheRow {
  id: string;
  code: string;
  nome: string | null;
  active: boolean;
  /** Presente só nas listagens: há atendimentos ligados ao guichê (impede a exclusão). */
  tem_historico?: boolean;
}

export interface SalaRow {
  id: string;
  codigo: string;
  nome: string;
  tipo: 'TRIAGEM' | 'CONSULTORIO' | 'MEDICACAO' | 'ADMINISTRATIVO' | 'OUTRA';
  active: boolean;
  /** Presente só nas listagens: há médicos ligados à sala (impede a exclusão). */
  tem_historico?: boolean;
}

export const listGuiches = async (db: Db): Promise<GuicheRow[]> =>
  (
    await db.query<GuicheRow>(
      `SELECT g.id, g.code, g.nome, g.active,
              EXISTS (SELECT 1 FROM tickets t WHERE t.guiche_id = g.id) AS tem_historico
         FROM guiches g WHERE g.arquivado_em IS NULL ORDER BY g.code`,
    )
  ).rows;

export const insertGuiche = async (db: Db, p: { code: string; nome: string | null }): Promise<GuicheRow> =>
  (
    await db.query<GuicheRow>(
      `INSERT INTO guiches (code, nome) VALUES ($1, $2) RETURNING id, code, nome, active`,
      [p.code, p.nome],
    )
  ).rows[0];

/** Atualiza só os campos informados (null = manter o valor atual). */
export const updateGuiche = async (
  db: Db,
  id: string,
  p: { code: string | null; nome: string | null; active: boolean | null },
): Promise<GuicheRow | null> =>
  (
    await db.query<GuicheRow>(
      `UPDATE guiches
          SET code = COALESCE($2, code),
              nome = COALESCE($3, nome),
              active = COALESCE($4, active)
        WHERE id = $1
        RETURNING id, code, nome, active`,
      [id, p.code, p.nome, p.active],
    )
  ).rows[0] ?? null;

export const findGuiche = async (db: Db, id: string): Promise<GuicheRow | null> =>
  (await db.query<GuicheRow>(`SELECT id, code, nome, active FROM guiches WHERE id = $1`, [id])).rows[0] ?? null;

export const listSalas = async (db: Db): Promise<SalaRow[]> =>
  (
    await db.query<SalaRow>(
      `SELECT s.id, s.codigo, s.nome, s.tipo, s.active,
              EXISTS (SELECT 1 FROM doctors d WHERE d.sala_id = s.id) AS tem_historico
         FROM salas s WHERE s.arquivado_em IS NULL ORDER BY s.codigo`,
    )
  ).rows;

export const insertSala = async (
  db: Db,
  p: { codigo: string; nome: string; tipo: SalaRow['tipo']; active: boolean },
): Promise<SalaRow> =>
  (
    await db.query<SalaRow>(
      `INSERT INTO salas (codigo, nome, tipo, active) VALUES ($1, $2, $3, $4)
       RETURNING id, codigo, nome, tipo, active`,
      [p.codigo, p.nome, p.tipo, p.active],
    )
  ).rows[0];

export const updateSala = async (
  db: Db,
  id: string,
  p: { codigo: string | null; nome: string | null; tipo: SalaRow['tipo'] | null; active: boolean | null },
): Promise<SalaRow | null> =>
  (
    await db.query<SalaRow>(
      `UPDATE salas
          SET codigo = COALESCE($2, codigo),
              nome = COALESCE($3, nome),
              tipo = COALESCE($4, tipo),
              active = COALESCE($5, active),
              updated_at = now()
        WHERE id = $1
        RETURNING id, codigo, nome, tipo, active`,
      [id, p.codigo, p.nome, p.tipo, p.active],
    )
  ).rows[0] ?? null;

export interface MedicoRow {
  id: string;
  nome: string;
  crm: string | null;
  sala_id: string | null;
  sala_nome: string | null;
  especialidade_id: string | null;
  especialidade_nome: string | null;
  active: boolean;
  /** Atendimentos ou login de operador ligados ao médico (impedem a exclusão). */
  tem_historico?: boolean;
}

const SELECT_MEDICO = `SELECT d.id, d.name AS nome, d.crm, d.sala_id, s.nome AS sala_nome,
                              d.especialidade_id, e.nome AS especialidade_nome, d.active,
                              (EXISTS (SELECT 1 FROM tickets t WHERE t.doctor_id = d.id)
                               OR EXISTS (SELECT 1 FROM operadores o WHERE o.medico_id = d.id)) AS tem_historico
                         FROM doctors d
                         LEFT JOIN salas s ON s.id = d.sala_id
                         LEFT JOIN especialidades e ON e.id = d.especialidade_id`;

export const listMedicos = async (db: Db): Promise<MedicoRow[]> =>
  (await db.query<MedicoRow>(`${SELECT_MEDICO} WHERE d.arquivado_em IS NULL ORDER BY d.name`)).rows;

export const findMedico = async (db: Db, id: string): Promise<MedicoRow | null> =>
  (await db.query<MedicoRow>(`${SELECT_MEDICO} WHERE d.id = $1`, [id])).rows[0] ?? null;

export const insertMedico = async (
  db: Db,
  p: { nome: string; crm: string | null; salaId: string | null; especialidadeId: string; active: boolean },
): Promise<string> =>
  (
    await db.query<{ id: string }>(
      `INSERT INTO doctors (name, crm, sala_id, especialidade_id, active) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [p.nome, p.crm, p.salaId, p.especialidadeId, p.active],
    )
  ).rows[0].id;

/** Atualiza só os campos informados. salaId/especialidadeId: undefined = manter; null = remover. */
export const updateMedico = async (
  db: Db,
  id: string,
  p: {
    nome: string | null;
    crm: string | null;
    salaId: string | null | undefined;
    especialidadeId: string | null | undefined;
    active: boolean | null;
  },
): Promise<void> => {
  await db.query(
    `UPDATE doctors
        SET name = COALESCE($2, name),
            crm = COALESCE($3, crm),
            sala_id = CASE WHEN $4::boolean THEN $5::uuid ELSE sala_id END,
            especialidade_id = CASE WHEN $6::boolean THEN $7::uuid ELSE especialidade_id END,
            active = COALESCE($8, active),
            updated_at = now()
      WHERE id = $1`,
    [
      id,
      p.nome,
      p.crm,
      p.salaId !== undefined,
      p.salaId ?? null,
      p.especialidadeId !== undefined,
      p.especialidadeId ?? null,
      p.active,
    ],
  );
};

export interface EspecialidadeRow {
  id: string;
  codigo: string;
  nome: string;
  active: boolean;
  /** Presente só nas listagens: médicos ou pacientes ligados à especialidade (impedem a exclusão). */
  tem_historico?: boolean;
}

export const listEspecialidades = async (db: Db): Promise<EspecialidadeRow[]> =>
  (
    await db.query<EspecialidadeRow>(
      `SELECT e.id, e.codigo, e.nome, e.active,
              (EXISTS (SELECT 1 FROM doctors d WHERE d.especialidade_id = e.id)
               OR EXISTS (SELECT 1 FROM tickets t WHERE t.especialidade_id = e.id)) AS tem_historico
         FROM especialidades e WHERE e.arquivado_em IS NULL ORDER BY e.nome`,
    )
  ).rows;

export const findEspecialidade = async (db: Db, id: string): Promise<EspecialidadeRow | null> =>
  (await db.query<EspecialidadeRow>(`SELECT id, codigo, nome, active FROM especialidades WHERE id = $1`, [id])).rows[0] ?? null;

export const insertEspecialidade = async (db: Db, p: { codigo: string; nome: string; active: boolean }): Promise<EspecialidadeRow> =>
  (
    await db.query<EspecialidadeRow>(
      `INSERT INTO especialidades (codigo, nome, active) VALUES ($1, $2, $3) RETURNING id, codigo, nome, active`,
      [p.codigo, p.nome, p.active],
    )
  ).rows[0];

export const updateEspecialidade = async (
  db: Db,
  id: string,
  p: { codigo: string | null; nome: string | null; active: boolean | null },
): Promise<EspecialidadeRow | null> =>
  (
    await db.query<EspecialidadeRow>(
      `UPDATE especialidades
          SET codigo = COALESCE($2, codigo), nome = COALESCE($3, nome), active = COALESCE($4, active)
        WHERE id = $1
        RETURNING id, codigo, nome, active`,
      [id, p.codigo, p.nome, p.active],
    )
  ).rows[0] ?? null;

/** Remove uma especialidade. Falha com 23503 se houver médicos ou pacientes ligados a ela. */
export const deleteEspecialidade = async (db: Db, id: string): Promise<number> =>
  (await db.query(`DELETE FROM especialidades WHERE id = $1`, [id])).rowCount ?? 0;

export const findSala = async (db: Db, id: string): Promise<SalaRow | null> =>
  (await db.query<SalaRow>(`SELECT id, codigo, nome, tipo, active FROM salas WHERE id = $1`, [id])).rows[0] ?? null;

/** Remove um guichê. Falha com código 23503 se houver senhas ligadas a ele (histórico). */
export const deleteGuiche = async (db: Db, id: string): Promise<number> =>
  (await db.query(`DELETE FROM guiches WHERE id = $1`, [id])).rowCount ?? 0;

/** Remove uma sala. Falha com código 23503 se algum médico ainda estiver ligado a ela. */
export const deleteSala = async (db: Db, id: string): Promise<number> =>
  (await db.query(`DELETE FROM salas WHERE id = $1`, [id])).rowCount ?? 0;

/** Remove um médico. Falha com código 23503 se houver atendimentos ou operador ligado a ele. */
export const deleteMedico = async (db: Db, id: string): Promise<number> =>
  (await db.query(`DELETE FROM doctors WHERE id = $1`, [id])).rowCount ?? 0;

/**
 * Arquiva (em vez de apagar) um cadastro que tem histórico de atendimentos: ele sai das listas,
 * mas as senhas e os eventos continuam referenciando-o.
 */
export const arquivarCadastro = async (
  db: Db,
  tabela: 'guiches' | 'salas' | 'doctors' | 'especialidades',
  id: string,
): Promise<number> =>
  (await db.query(`UPDATE ${tabela} SET arquivado_em = COALESCE(arquivado_em, now()) WHERE id = $1`, [id])).rowCount ?? 0;
