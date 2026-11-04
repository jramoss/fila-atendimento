# Regras de negócio

As regras que o sistema aplica ao atendimento. Elas estão no backend (`domain/` e `services/`) e são
cobertas por testes; as telas apenas refletem o que o servidor decide.

## Fluxo

Totem → Recepção (guichê) → Triagem → Consultório (médico). Vermelho (emergência) vai para a sala de
emergência. O diagrama de estados está em [arquitetura.md](arquitetura.md#ciclo-de-vida-da-senha).

## Senhas

- O **número da senha não muda** do totem até a finalização, e **não reinicia** a cada dia (cada senha
  tem número único em todo o histórico).
- **Um paciente não pode ter dois atendimentos ativos** ao mesmo tempo (conferido pelo CPF).
- O totem oferece **Atendimento geral** e **Atendimento preferencial** (idosos, gestantes, lactantes,
  pessoas com deficiência e autistas).

## Chamadas

- **Um guichê, um paciente por vez:** não se chama outra senha enquanto a atual não for cadastrada ou
  devolvida.
- **Um médico, um paciente por vez:** finalize o atendimento atual antes de chamar outro.
- **Triagem:** chama pela ordem de cadastro na recepção.
- **Operador em pausa não chama** (recepção, triagem, médico e sala de emergência). Pode finalizar o que
  já estava em andamento.

## Fila médica

- **A cor (gravidade) manda.** Ordem: Emergência, Muito urgente, Urgente, Pouco urgente, Não urgente.
  Dentro da mesma cor, o **atendimento preferencial** passa à frente; depois, quem entrou primeiro.
- **Especialidades:** a triagem escolhe a especialidade do paciente (por exemplo, Clínica geral,
  Pediatria, Ortopedia, Ginecologia). Cada médico pertence a uma especialidade e só recebe pacientes
  dela. Emergência dispensa a especialidade.
- **Emergência (vermelho)** sai da fila comum e vai para a **sala de emergência**, com alerta na TV e
  nos painéis. O médico a chama por um botão próprio, e ela tem prioridade sobre a fila comum.
- **Tempo máximo de espera por cor:** Emergência 0 min, Muito urgente 10, Urgente 60, Pouco urgente
  120, Não urgente 240. Passou do limite, o paciente aparece como **Atrasado**, para reavaliação.

## Dia de atendimento

- **Iniciar o dia** abre o dia. Só com o dia aberto o totem emite senhas. Os totais de "hoje" no painel
  começam do zero.
- **Encerrar o dia** fecha o dia, **cancela as esperas** e **finaliza os atendimentos em curso**. A TV
  volta ao estado de espera. **Nada é apagado**: senhas e eventos ficam no histórico.
- Só pode haver **um dia aberto** por vez.

## Cadastros

- **Excluir** funciona em qualquer item. O servidor só remove cadastro **desativado**, então um item
  ativo é desativado antes (e se o servidor recusar, o motivo aparece na tela).
- Cadastro **com histórico** (senhas ligadas a um guichê, atendimentos ou login ligado a um médico,
  médicos ligados a uma sala ou especialidade) **não é apagado**: é **arquivado**. Ele sai das listas e
  das telas de atendimento, e o histórico continua no banco.
- **Não é possível desativar** um guichê com paciente chamado, nem o último administrador ativo.
- Um operador não pode excluir a si mesmo.
- O cadastro de paciente por CPF **atualiza** o nome e os dados de um CPF já existente.

## Pausa do operador

Cada operador logado está **Disponível** ou **Em pausa** (com o motivo: intervalo, almoço, reunião,
treinamento ou outro). O estado aparece no menu do próprio operador e no painel gerencial, e vale na
hora, sem precisar sair e entrar de novo.

## TV da sala de espera

Mostra só **senha, guichê, sala e nome do médico**. Não mostra prioridade nem dado do paciente. Sem
chamada, exibe uma apresentação de slides e vídeos configurável (`frontend/public/tv/midia`).
