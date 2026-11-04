/** Valida um CPF: 11 dígitos, sem sequência repetida e com os dois dígitos verificadores corretos. */
export function isValidCpf(value: string): boolean {
  const cpf = value.replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  const digit = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += Number(cpf[i]) * (length + 1 - i);
    }
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

/** Retorna só os dígitos do CPF (formato usado no banco). */
export function normalizeCpf(value: string): string {
  return value.replace(/\D/g, '');
}
