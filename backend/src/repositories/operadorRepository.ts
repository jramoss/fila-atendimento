import type { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

export type Papel = 'ADMIN' | 'RECEPCAO' | 'TRIAGEM' | 'MEDICO';

export interface OperadorRow {
  id: string;
  usuario: string;
  nome: string;
  papel: Papel;
  medico_id: string | null;
  medico_nome: string | null;
  senha_salt: string;
  senha_hash: string;
  ativo: boolean;
  pausado_em: Date | null;
  motivo_pausa: string | null;
}

const SELECT = `SELECT o.id, o.usuario, o.nome, o.papel, o.medico_id, d.name AS medico_nome,
                       o.senha_salt, o.senha_hash, o.ativo, o.pausado_em, o.motivo_pausa
                  FROM operadores o LEFT JOIN doctors d ON d.id = o.medico_id`;

export const findOperadorByUsuario = async (db: Db, usuario: string): Promise<OperadorRow | null> =>
  (await db.query<OperadorRow>(`${SELECT} WHERE o.usuario = $1`, [usuario])).rows[0] ?? null;

export const findOperadorById = async (db: Db, id: string): Promise<OperadorRow | null> =>
  (await db.query<OperadorRow>(`${SELECT} WHERE o.id = $1`, [id])).rows[0] ?? null;

export const listOperadores = async (db: Db): Promise<OperadorRow[]> =>
  (await db.query<OperadorRow>(`${SELECT} ORDER BY o.usuario`)).rows;

export const countOperadores = async (db: Db): Promise<number> =>
  (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM operadores`)).rows[0].n;

export const countAdminsAtivos = async (db: Db): Promise<number> =>
  (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM operadores WHERE papel = 'ADMIN' AND ativo`,
    )
  ).rows[0].n;

export const insertOperador = async (
  db: Db,
  p: { usuario: string; nome: string; papel: Papel; medicoId: string | null; salt: string; hash: string },
): Promise<string> =>
  (
    await db.query<{ id: string }>(
      `INSERT INTO operadores (usuario, nome, papel, medico_id, senha_salt, senha_hash)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [p.usuario, p.nome, p.papel, p.medicoId, p.salt, p.hash],
    )
  ).rows[0].id;

/** Atualiza só os campos informados. medicoId undefined = manter. */
export const updateOperador = async (
  db: Db,
  id: string,
  p: {
    nome: string | null;
    papel: Papel | null;
    medicoId: string | null | undefined;
    ativo: boolean | null;
    senha: { salt: string; hash: string } | null;
  },
): Promise<void> => {
  await db.query(
    `UPDATE operadores
        SET nome = COALESCE($2, nome),
            papel = COALESCE($3, papel),
            medico_id = CASE WHEN $4::boolean THEN $5::uuid ELSE medico_id END,
            ativo = COALESCE($6, ativo),
            senha_salt = COALESCE($7, senha_salt),
            senha_hash = COALESCE($8, senha_hash),
            atualizado_em = now()
      WHERE id = $1`,
    [
      id,
      p.nome,
      p.papel,
      p.medicoId !== undefined,
      p.medicoId ?? null,
      p.ativo,
      p.senha?.salt ?? null,
      p.senha?.hash ?? null,
    ],
  );
};

/** Remove um operador. O histórico guarda o usuário como texto, então não há vínculo que impeça. */
/** Marca o operador em pausa (ou troca o motivo). */
export const definirPausa = async (db: Db, id: string, motivo: string): Promise<number> =>
  (
    await db.query(
      `UPDATE operadores SET pausado_em = COALESCE(pausado_em, now()), motivo_pausa = $2 WHERE id = $1`,
      [id, motivo],
    )
  ).rowCount ?? 0;

/** Retoma o atendimento: sai da pausa. */
export const limparPausa = async (db: Db, id: string): Promise<number> =>
  (await db.query(`UPDATE operadores SET pausado_em = NULL, motivo_pausa = NULL WHERE id = $1`, [id])).rowCount ?? 0;

export const deleteOperador = async (db: Db, id: string): Promise<number> =>
  (await db.query(`DELETE FROM operadores WHERE id = $1`, [id])).rowCount ?? 0;
