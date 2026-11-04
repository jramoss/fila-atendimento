# Referência da API

A API é HTTP com JSON. As ações exigem **login** (cookie de sessão `fila.sid`), exceto as rotas
públicas. O índice das rotas em JSON está em `GET /api`.

## Convenções

- **Corpo e respostas:** JSON. O corpo das requisições é limitado a 10 KB.
- **Erros:** sempre no formato `{ "error": { "code": "...", "message": "..." } }`.

| Status | Quando |
|---|---|
| 400 | dado inválido (CPF, data, campo obrigatório) |
| 401 | sem login ou sessão expirada |
| 403 | perfil sem permissão para a ação |
| 404 | item não encontrado |
| 409 | conflito de regra: transição inválida, guichê ou médico ocupado, operador em pausa, dia de atendimento fechado, cadastro em uso |
| 429 | muitas tentativas de login (15 por 15 minutos) |

- **Operador das ações:** vem da sessão. Não existe cabeçalho para "informar" quem agiu.
- **Identificadores:** UUID para guichês, salas, médicos, especialidades, operadores e senhas.

## Rotas públicas

| Método | Rota | O que faz |
|---|---|---|
| POST | `/api/auth/login` | entra (`usuario`, `senha`). Limitada a 15 tentativas erradas por 15 minutos |
| POST | `/api/tickets` | totem: emite uma senha (`tipo`: `GERAL` ou `PREFERENCIAL`). Responde 409 se o dia de atendimento não estiver aberto |
| GET | `/healthz` | saúde do serviço e do banco |
| GET | `/api` | índice das rotas |

## Qualquer operador logado

| Método | Rota | O que faz |
|---|---|---|
| POST | `/api/auth/logout` | sai |
| GET | `/api/auth/eu` | operador da sessão (perfil, médico ligado, estado de pausa) |
| POST | `/api/auth/pausa` | entra em pausa (`motivo`: `INTERVALO`, `ALMOCO`, `REUNIAO`, `TREINAMENTO` ou `OUTRO`) |
| DELETE | `/api/auth/pausa` | retoma o atendimento |
| GET | `/api/filas` | foto das filas (recepção, triagem, médica, emergência, em atendimento) |
| GET | `/api/fila-medica` | fila médica na ordem de atendimento, com tempo de espera e atraso. Médico logado vê só a fila da sua especialidade |
| GET | `/api/tickets/:id` | dados da senha |
| GET | `/api/tickets/:id/historico` | histórico de transições |
| GET | `/api/guiches`, `/api/salas`, `/api/medicos`, `/api/especialidades` | listas de cadastros (não trazem itens arquivados) |

## Recepção e administrador

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/recepcao/atual?guicheId=` | senha aberta no guichê |
| POST | `/api/recepcao/chamar` | chama a próxima senha (`guicheId`). Recusa se o operador estiver em pausa |
| POST | `/api/pacientes/busca` | busca um paciente já cadastrado (`cpf` no corpo), para preencher o formulário. 404 se não existir |
| POST | `/api/tickets/:id/cadastro` | cadastra o paciente na senha (`cpf`, `nome`, `dataNascimento` em AAAA-MM-DD, `telefone`) |
| POST | `/api/tickets/:id/voltar-recepcao` | paciente não compareceu: devolve à fila e libera o guichê |

## Triagem e administrador

| Método | Rota | O que faz |
|---|---|---|
| POST | `/api/triagem/chamar` | chama o próximo da triagem. Recusa se o operador estiver em pausa |
| POST | `/api/tickets/:id/triagem` | define a prioridade (`prioridade`) e a especialidade (`especialidadeId`; só pode faltar em `EMERGENCIA`) |
| POST | `/api/tickets/:id/voltar-triagem` | devolve à fila da triagem, mantendo a posição |

## Médico

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/medico/atual` | atendimento aberto do médico da sessão |
| POST | `/api/medico/chamar` | chama o próximo da fila da especialidade do médico. Recusa se houver atendimento aberto ou se estiver em pausa |
| POST | `/api/emergencia/chamar` | chama o próximo da sala de emergência. Recusa em pausa |
| POST | `/api/tickets/:id/finalizar` | finaliza o próprio atendimento |

## Recepção, triagem e administrador

| Método | Rota | O que faz |
|---|---|---|
| POST | `/api/tickets/:id/cancelar` | cancela a senha (antes do atendimento médico) |

## Administrador

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/dashboard` | indicadores do dia, filas, equipe logada e em pausa |
| GET | `/api/dia` | estado do dia de atendimento |
| POST | `/api/dia/iniciar` | abre o dia (o totem passa a emitir) |
| POST | `/api/dia/encerrar` | fecha o dia: cancela esperas e finaliza atendimentos em curso |
| POST, PATCH, DELETE | `/api/guiches`, `/api/salas`, `/api/medicos`, `/api/especialidades` | cadastros. `DELETE` exige item desativado; com histórico, **arquiva** (a resposta traz `{ "arquivado": true }`) |
| GET, POST, PATCH, DELETE | `/api/operadores` | operadores. `DELETE` exige operador desativado, que não seja o próprio nem o último administrador |

## Eventos em tempo real

Socket.io em `/socket.io` (origem permitida por `CORS_ORIGIN`). Os eventos são **públicos** e por isso
não levam dado de paciente.

| Evento | Quando | Conteúdo |
|---|---|---|
| `atualizar_filas` | a qualquer mudança nas filas (agrupado) e ao conectar | foto das filas: por seção (`recepcao`, `triagem`, `medica`, `emergencia`, `atendimento`) o total e os itens com `number`, `label`, `status`, `preferencial` e horários. Sem prioridade, paciente ou médico |
| `ticket_chamado` | uma senha é chamada | `ticket` (rótulo), `sala` (`RECEPCAO`, `TRIAGEM`, `MEDICO` ou `EMERGENCIA`), `guiche`, `medico`, `local`, `chamadoEm` |
| `alerta_emergencia` | a triagem classifica um paciente como vermelho | `ticket` (rótulo) e `at` |
| `dia_mudou` | o dia de atendimento é aberto ou encerrado | `aberto` e `at` |

## Exemplo: emitir e chamar

```bash
# 1. totem emite uma senha (público; exige dia aberto)
curl -s -X POST http://localhost:3001/api/tickets \
  -H 'content-type: application/json' -d '{"tipo":"GERAL"}'

# 2. login do operador (guarda o cookie de sessão)
curl -s -c cookies.txt -X POST http://localhost:3001/api/auth/login \
  -H 'content-type: application/json' -d '{"usuario":"<usuario>","senha":"<senha>"}'

# 3. recepção chama a próxima senha de um guichê
curl -s -b cookies.txt -X POST http://localhost:3001/api/recepcao/chamar \
  -H 'content-type: application/json' -d '{"guicheId":"<uuid-do-guiche>"}'
```
