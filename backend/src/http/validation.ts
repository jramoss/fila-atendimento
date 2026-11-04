import { z } from 'zod';
import { PRIORITY_LEVELS } from '../domain/priority';
import { ValidationError } from '../domain/errors';
import { isValidCpf } from '../domain/cpf';
import { MOTIVOS_PAUSA } from '../domain/pausa';

/** Pausa do operador: o motivo precisa estar na lista fechada. */
export const pausaBody = z.object({
  motivo: z.enum(MOTIVOS_PAUSA, { message: 'motivo de pausa inválido' }),
});

/** Valida com Zod e converte o erro para ValidationError (resposta 400 com a lista de problemas). */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.') || 'corpo'}: ${i.message}`);
    throw new ValidationError(problems.join('; '));
  }
  return result.data;
}

export const uuidParam = z.uuid({ message: 'id deve ser um UUID' });

export const guicheBody = z.object({
  guicheId: z.uuid({ message: 'guicheId deve ser um UUID' }),
});

export const medicoBody = z.object({
  medicoId: z.uuid({ message: 'medicoId deve ser um UUID' }),
});

export const cadastroBody = z.object({
  cpf: z
    .string()
    .refine((v) => isValidCpf(v), { message: 'CPF inválido' }),
  nome: z.string().trim().min(2, 'nome muito curto').max(120),
  dataNascimento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'use o formato AAAA-MM-DD')
    .refine((v) => {
      // Confere se a data existe de fato (ex.: 2026-02-30 é recusado)
      const d = new Date(`${v}T00:00:00Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    }, 'data de nascimento inexistente')
    .nullish(),
  telefone: z.string().max(30).nullish(),
});

/** Código de guichê e de sala: mesma regra para os dois. Sempre salvo em maiúsculas. */
const codigo = z
  .string()
  .trim()
  .min(1, 'código obrigatório')
  .max(20, 'código com no máximo 20 caracteres')
  .regex(/^[A-Za-z0-9-]+$/, 'código aceita só letras, números e hífen')
  .transform((v) => v.toUpperCase());

/** Nome de guichê e de sala: mesma regra para os dois. */
const nomeCurto = (max: number) =>
  z
    .string()
    .trim()
    .min(2, 'nome com pelo menos 2 caracteres')
    .max(max, `nome com no máximo ${max} caracteres`);

export const guicheCriacao = z.object({
  codigo,
  nome: nomeCurto(80),
});

export const guicheAtualizacao = z
  .object({
    codigo: codigo.optional(),
    nome: nomeCurto(80).optional(),
    ativo: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'nenhum campo para atualizar');

const crm = z
  .string()
  .trim()
  .min(3, 'CRM com pelo menos 3 caracteres')
  .max(20, 'CRM com no máximo 20 caracteres')
  .regex(/^[A-Za-z0-9\/-]+$/, 'CRM aceita só letras, números, barra e hífen');

export const medicoCriacao = z.object({
  nome: nomeCurto(80),
  crm: crm.nullish(),
  salaId: z.uuid({ message: 'salaId deve ser um UUID' }).nullish(),
  especialidadeId: z.uuid({ message: 'especialidadeId deve ser um UUID' }).nullish(),
  ativo: z.boolean().optional(),
});

export const medicoAtualizacao = z
  .object({
    nome: nomeCurto(80).optional(),
    crm: crm.optional(),
    salaId: z.uuid({ message: 'salaId deve ser um UUID' }).nullable().optional(),
    especialidadeId: z.uuid({ message: 'especialidadeId deve ser um UUID' }).nullable().optional(),
    ativo: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'nenhum campo para atualizar');

export const salaCriacao = z.object({
  codigo,
  nome: nomeCurto(80),
  tipo: z.enum(['TRIAGEM', 'CONSULTORIO', 'MEDICACAO', 'ADMINISTRATIVO', 'OUTRA'], { message: 'tipo deve ser TRIAGEM, CONSULTORIO, MEDICACAO, ADMINISTRATIVO ou OUTRA' }),
  ativo: z.boolean().optional(),
});

export const salaAtualizacao = z
  .object({
    codigo: codigo.optional(),
    nome: nomeCurto(80).optional(),
    tipo: z.enum(['TRIAGEM', 'CONSULTORIO', 'MEDICACAO', 'ADMINISTRATIVO', 'OUTRA']).optional(),
    ativo: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'nenhum campo para atualizar');

export const triagemBody = z.object({
  prioridade: z.enum(PRIORITY_LEVELS, { message: `prioridade deve ser uma de: ${PRIORITY_LEVELS.join(', ')}` }),
  // obrigatória para as cores que vão à fila médica; ignorada no vermelho (emergência)
  especialidadeId: z.uuid({ message: 'especialidadeId deve ser um UUID' }).nullish(),
});

/** Totem: senha geral ou preferencial. Sem corpo = geral. */
export const emissaoBody = z
  .object({
    tipo: z.enum(['GERAL', 'PREFERENCIAL'], { message: 'tipo deve ser GERAL ou PREFERENCIAL' }).optional(),
  })
  .optional();

export const especialidadeCriacao = z.object({
  codigo,
  nome: nomeCurto(80),
  ativo: z.boolean().optional(),
});

export const especialidadeAtualizacao = z
  .object({
    codigo: codigo.optional(),
    nome: nomeCurto(80).optional(),
    ativo: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'nenhum campo para atualizar');
