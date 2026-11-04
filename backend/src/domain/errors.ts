/** Erro de aplicação com status HTTP. O handler de erros do Express converte para resposta. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class NotFoundError extends AppError {
  constructor(what: string) {
    super(404, `${what} não encontrado(a)`, 'NOT_FOUND');
  }
}

/** Estado atual não permite a operação (ex.: ticket já foi chamado por outro atendente). */
export class ConflictError extends AppError {
  constructor(message: string) {
    super(409, message, 'CONFLICT');
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(400, message, 'VALIDATION_ERROR');
  }
}
