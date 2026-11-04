/** Motivos de pausa do operador. A lista é fechada: o banco também confere (CHECK). */
export const MOTIVOS_PAUSA = ['INTERVALO', 'ALMOCO', 'REUNIAO', 'TREINAMENTO', 'OUTRO'] as const;

export type MotivoPausa = (typeof MOTIVOS_PAUSA)[number];

export const ROTULO_MOTIVO_PAUSA: Record<MotivoPausa, string> = {
  INTERVALO: 'Intervalo',
  ALMOCO: 'Almoço',
  REUNIAO: 'Reunião',
  TREINAMENTO: 'Treinamento',
  OUTRO: 'Outro',
};
