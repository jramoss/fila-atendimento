# Guia de uso: Guichês, Triagem e Médicos

Este guia explica, passo a passo, como cada atendente usa o sistema de filas.
Para o paciente, o caminho é este:

```
Totem (retira a senha) → Recepção (guichê) → Triagem → Consultório (médico)
```

Cada senha tem um número, como **T-101**. O número é o mesmo do início ao fim do atendimento.

> **Endereços das telas**
>
> | Tela | Endereço | Quem usa |
> |---|---|---|
> | Totem | `/totem/` | Paciente |
> | Recepção | `/operador/recepcao.html` | Atendente do guichê |
> | Triagem | `/operador/triagem.html` | Enfermeiro |
> | Médico | `/operador/medico.html` | Médico |
> | TV da sala de espera | `/tv/` | Conferência e sala de espera |
> | Painel gerencial | `/dashboard/` | Administrador |
> | Cadastros (guichês, salas, especialidades, médicos, operadores) | `/cadastros/` | Administrador |
>
> **Entrar no sistema**
>
> Cada atendente tem o seu **usuário e senha**, criados pelo administrador. Ao abrir uma tela
> de atendimento, o sistema pede o login e leva você para a tela do seu perfil:
> recepção, triagem, médico ou painel do administrador. O seu nome fica registrado em
> cada ação. Para sair, abra o seu nome no canto direito do menu e use **Sair do sistema**.
> Se a sua sessão expirar, o sistema volta sozinho para o login.
>
> Esqueceu a senha? Peça ao administrador para redefinir.

---

## 1. Totem (para o paciente)

1. O paciente toca em **Atendimento geral** ou **Atendimento preferencial**. O preferencial é para idosos,
   gestantes, lactantes, pessoas com deficiência e autistas.
2. A tela mostra o número da senha (ex.: T-101), o tipo e a hora da emissão.
3. A tela volta sozinha ao início depois de 10 segundos.
4. O paciente aguarda ser chamado na TV.

Se o sistema não responder em alguns segundos, a tela mostra uma mensagem. Tente de novo em
instantes. Se continuar, chame o atendente da recepção.

---

## 2. Recepção (atendente do guichê)

### Antes de começar
- Confirme o **número do seu guichê** (ex.: guichê 1). Ele é cadastrado pelo TI em
  `/cadastros/`, aba **Guichês**.
- Um guichê só pode ter **um paciente chamado por vez**. Enquanto você não cadastrar o paciente
  atual, o sistema não deixa chamar outro.

### Chamar o próximo paciente
1. Clique em **Chamar próximo** no painel da recepção.
2. O sistema escolhe a senha de **menor número** que está esperando na recepção.
3. A senha aparece na TV com o destino **Guichê X**.
4. Leve o paciente ao seu guichê.

### Cadastrar o paciente
Com o paciente à frente, preencha o cadastro **na mesma senha** que foi chamada:

| Campo | Obrigatório | Observação |
|---|---|---|
| CPF | Sim | Precisa ser um CPF válido. Não é aceito número inventado. |
| Nome | Sim | Pelo menos 2 letras. |
| Data de nascimento | Não | Formato dia/mês/ano. Data inexistente (ex.: 30/02) é recusada. |
| Telefone | Não | Opcional. |

Ao confirmar, a senha **continua com o mesmo número** e vai para a fila da triagem.
Você não precisa gerar uma senha nova.

### Paciente não compareceu
Se o paciente foi chamado e não apareceu no guichê:
1. Use **Devolver à fila** na senha dele.
2. A senha volta para a fila da recepção, com o **mesmo número**, e o guichê fica livre
   para chamar outro.

### Mensagens comuns

| Mensagem | O que significa | O que fazer |
|---|---|---|
| "Este guichê já tem um paciente chamado" | Você ainda tem um paciente em aberto | Cadastre-o ou devolva-o à fila |
| "Este paciente já possui um atendimento em andamento" | O CPF já tem outra senha ativa | Confira com o paciente; ele pode já estar em atendimento |
| "CPF inválido" | Algum dígito do CPF está errado | Confirme o documento com o paciente |
| "Já existe um guichê com este código" | (Cadastros) código repetido | Escolha outro código |

---

## 3. Triagem (enfermeiro)

### Chamar o próximo paciente
1. Clique em **Chamar próximo** no painel da triagem.
2. O sistema chama o paciente **na ordem em que ele foi cadastrado na recepção**, sem pular ninguém.
3. A TV mostra **Triagem** e o número da senha.

### Escolher a especialidade
Antes da prioridade, escolha a **especialidade** do paciente (Clínica geral, Pediatria, Ortopedia,
Ginecologia...). O paciente vai para a fila médica dessa especialidade, e só os médicos dela o chamam.
Para **emergência** a especialidade não é necessária.

### Definir a prioridade
Ao terminar a triagem, escolha **uma** prioridade:

| Prioridade | Quando usar | Tempo máximo de espera |
|---|---|---|
| **Emergência** (vermelho) | Risco imediato à vida. Vai para a **sala de emergência**. | 0 min |
| **Muito urgente** (laranja) | Quadro grave, sem risco imediato. | 10 min |
| **Urgente** (amarelo) | Precisa de atendimento logo. | 60 min |
| **Pouco urgente** (verde) | Pode aguardar com segurança. | 120 min |
| **Não urgente** (azul) | Pode aguardar mais. | 240 min |

- **Emergência:** o sistema dispara alerta na TV (tela cheia, com alarme) e nos painéis dos operadores.
  O paciente sai da fila comum e é chamado pelo médico em **Chamar da sala de emergência**.
- **Demais cores:** o paciente vai para a fila médica da especialidade. Dentro dela, a ordem é:
  1. **Primeiro a cor mais grave** (mesmo que tenha chegado depois);
  2. **Dentro da mesma cor, o atendimento preferencial** passa à frente;
  3. **Depois, quem entrou na fila primeiro.**
- Quando o tempo de espera passa do máximo da cor, o paciente aparece marcado como **Atrasado**.
  Reavalie a prioridade.

### Paciente saiu da sala antes da triagem
Use **Devolver à triagem**. O paciente volta para a fila da triagem **na mesma posição**,
mantendo o número. Ele não perde a vez.

---

## 4. Médico (consultório)

### Antes de começar
- Peça ao TI o **cadastro do seu nome de médico** e a **sala** onde você atende
  (cadastro em `/cadastros/`, aba **Médicos**). No painel, escolha o seu nome na lista.

### Chamar o próximo paciente
1. Clique em **Chamar próximo** no painel do médico.
2. O sistema escolhe o paciente da fila médica **pela regra de prioridade** descrita acima.
3. A TV mostra **Consultório** e o seu nome, para o paciente saber onde ir.
4. Se a fila estiver vazia, o sistema avisa que não há ninguém aguardando.

### Ver a fila
A lista da fila médica mostra os pacientes na **ordem em que serão chamados**.

### Emergência (vermelho)
Quando a triagem classifica um paciente como emergência, a TV e o seu painel tocam o alarme e mostram
o aviso. O paciente fica na **Sala de emergência**, fora da fila comum. Clique em
**Chamar da sala de emergência** para chamá-lo; ele tem prioridade sobre a fila comum.

### Pacientes atrasados
Na fila, o paciente que passou do tempo máximo da sua cor aparece com a marca **Atrasado**.
Chame-o ou peça à triagem que reavalie a prioridade.

### Encerrar o atendimento
Ao final da consulta, clique em **Finalizar atendimento**. A senha sai da fila e fica registrada
como concluída.

### Cancelamento
Os painéis não têm botão de cancelar. Se uma senha precisar ser cancelada, peça ao TI.
Depois que o médico chama o paciente, ela não pode mais ser cancelada: finalize o atendimento.

---

## 5. TV da sala de espera (para conferência)

- **Senha chamada** aparece em destaque, com o destino (guichê, triagem, consultório ou sala de emergência).
- **Emergência:** uma senha vermelha ocupa a tela inteira, pisca e toca o alarme por 15 segundos
  (toque na tela para fechar).
- A lista **Próximos na recepção** mostra as próximas senhas.
- **Últimas chamadas** mostra as 5 últimas e continua ali se a página for recarregada.
- Sem chamada, a TV passa uma **apresentação** de slides e vídeos (avisos e campanhas da unidade). Ao
  chamar uma senha, a apresentação some na hora. O TI configura o conteúdo em
  `frontend/public/tv/midia/`.
- Toque em **Ativar som** uma vez para ouvir os avisos. Os navegadores exigem esse toque.
- A TV **não mostra** prioridade nem dados do paciente.
- Se aparecer **Sem conexão**, a TV está tentando reconectar. Espere alguns segundos.
  Se não voltar, avise o TI.

---

## 6. Início e fim do dia (administrador)

No **Painel gerencial** (`/dashboard/`), o cartão **Dia de atendimento** controla a rotina diária.

1. **De manhã, clique em Iniciar o dia.** Só com o dia aberto o totem emite senhas. Enquanto estiver
   fechado, o totem mostra "Atendimento ainda não iniciado".
2. **No fim do expediente, clique em Encerrar o dia.** O sistema pede confirmação, cancela as senhas que
   ficaram esperando e finaliza os atendimentos em andamento. A TV volta ao estado de espera.

O histórico de senhas e atendimentos **não é apagado**. Os números de "hoje" no painel recomeçam do zero
quando o dia é aberto.

---

## 7. Pausa

Quem vai se ausentar (intervalo, almoço, reunião) deve **entrar em pausa**.

1. Clique no seu nome, no canto direito do menu.
2. Escolha o motivo e clique em **Iniciar pausa**.
3. Ao voltar, abra o mesmo painel e clique em **Retomar atendimento**.

Em pausa, o sistema **não deixa chamar pacientes**. Você ainda pode finalizar um atendimento que já
estava em andamento. O administrador vê quem está em pausa, e por quê, no painel gerencial.

---

## 8. Perguntas frequentes

**Um paciente pediu para trocar de senha com outro. Pode?**
Não. Cada senha é do paciente que a retirou. O sistema não permite trocar.

**Um paciente chamou a senha de outro e não é ele?**
Não cadastre. Devolva à fila e chame de novo, para o paciente certo.

**Errei o número do guichê ao chamar.**
Devolva a senha à fila com o botão de devolver e chame de novo pelo guichê certo.

**A TV não mostrou a chamada.**
Confira se a TV está em **Conectado**. Se estiver, peça ao paciente para aguardar e avise o TI.

**O paciente voltou depois de muito tempo.**
A senha continua valendo e mantém a posição. A equipe decide se ele ainda pode ser atendido.

---

## 9. Para o TI (referência técnica)

- Telas: `http://IP-DO-SERVIDOR:3001/` (página inicial com todas as telas), `/totem/`, `/tv/`,
  `/operador/recepcao.html`, `/operador/triagem.html`, `/operador/medico.html`, `/dashboard/`, `/cadastros/`.
- A TV e os painéis recebem atualizações em tempo real pelo Socket.io (`/socket.io`).
- Para acessar de outros computadores da rede, defina `APP_BIND=0.0.0.0` no `.env` e, se possível,
  use HTTPS com `COOKIE_SECURE=true`.
- Documentação técnica: [arquitetura](arquitetura.md), [API](api.md) e
  [regras de negócio](regras-de-negocio.md).
