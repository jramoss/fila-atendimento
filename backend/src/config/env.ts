import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatória'),
  CORS_ORIGIN: z.string().default('*'),
  SNAPSHOT_DEBOUNCE_MS: z.coerce.number().int().min(0).max(5000).default(150),
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET precisa ter pelo menos 32 caracteres aleatórios')
    .refine((v) => !/troque|exemplo|dev-secret/i.test(v), 'SESSION_SECRET não pode ser o valor de exemplo'),
  SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(480),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Administrador criado na primeira execução, se ainda não existir nenhum operador. */
  ADMIN_USUARIO: z.string().optional(),
  ADMIN_SENHA: z.string().min(8, 'ADMIN_SENHA precisa ter pelo menos 8 caracteres').optional(),
  RUN_MIGRATIONS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof schema>;

/** Lê e valida as variáveis de ambiente. Falha cedo, com mensagem clara, se algo estiver errado. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${problems}`);
  }
  return parsed.data;
}
