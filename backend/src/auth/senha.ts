import crypto from 'crypto';

/** Hash de senha com scrypt e sal aleatório. Nunca guardamos a senha em texto. */
export function gerarHash(senha: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(senha, salt, 64).toString('hex');
  return { salt, hash };
}

/** Compara a senha informada com o hash guardado, em tempo constante. */
export function conferirSenha(senha: string, salt: string, hashEsperado: string): boolean {
  const calculado = crypto.scryptSync(senha, salt, 64);
  const esperado = Buffer.from(hashEsperado, 'hex');
  return calculado.length === esperado.length && crypto.timingSafeEqual(calculado, esperado);
}

/** Regras mínimas de senha. */
export function validarNovaSenha(senha: string): string | null {
  if (senha.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (senha.length > 200) return 'A senha é longa demais.';
  return null;
}
