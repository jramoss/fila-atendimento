# Arquitetura

Visão técnica do sistema para quem vai manter ou evoluir o código. Para instalar e usar, veja o
[README](../README.md); para as regras do atendimento, veja [regras-de-negocio.md](regras-de-negocio.md).

## Visão geral

```mermaid
flowchart LR
    subgraph Navegadores
        T[Totem]
        TV[TV da sala de espera]
        OP[Telas de operação<br/>recepção, triagem, médico]
        AD[Painel e cadastros<br/>administrador]
    end

    subgraph Backend[Backend - Node.js e TypeScript]
        H[Express: rotas, validação,<br/>sessão e guardas por perfil]
        S[Serviços<br/>casos de uso]
        R[Repositórios<br/>SQL]
        B[Barramento de eventos]
        IO[Socket.io]
    end

    DB[(PostgreSQL)]

    T -->|HTTP| H
    OP -->|HTTP| H
    AD -->|HTTP| H
    H --> S --> R --> DB
    S -->|eventos, depois do commit| B --> IO
    IO -->|tempo real| TV
    IO -->|tempo real| OP
    IO -->|tempo real| AD
```

O backend também **serve o frontend** (arquivos estáticos de `frontend/public`). Em produção há um
único contêiner de aplicação e um de banco.

## Monorepo

| Pacote | Conteúdo |
|---|---|
| `backend/` | API, tempo real, regras de negócio, SQL e migrações (TypeScript, compilado com `tsc`) |
| `frontend/` | Telas em HTML, CSS e JavaScript puros, sem etapa de build. Tem um verificador de sintaxe |

A raiz usa **npm workspaces**: `npm install`, `npm test`, `npm run build` e `npm start` rodam na raiz.
O backend lê o `.env` da raiz pelo carregamento nativo do Node (`--env-file-if-exists`).

## Camadas do backend

```
backend/src/
├── http/           rotas (app.ts), controllers, validação (zod), sessão e guardas por perfil
├── services/       casos de uso: tickets, filas, cadastros, operadores, painel, dia de atendimento
├── repositories/   SQL puro (pg), sem regra de negócio
├── domain/         regras puras: estados e transições, prioridade, ordenação, CPF, pausa, erros
├── events/         barramento de eventos de domínio (em memória)
├── realtime/       Socket.io: ligação do barramento aos clientes
├── auth/           hash de senha (scrypt)
├── config/         leitura e validação das variáveis de ambiente (zod)
└── db/             pool, runner de migrações e as migrações SQL
```

Regras de dependência: `http → services → repositories`; `domain` não depende de nada acima dele.
Controllers só validam a entrada, chamam um serviço e respondem. Regras de negócio ficam nos serviços
e no domínio.

## Ciclo de vida da senha

A senha é **um único registro** da emissão no totem até o fim; o número não muda. As transições
permitidas ficam em `domain/status.ts`. Qualquer outra é recusada antes de chegar ao banco e vira
conflito (HTTP 409).

```mermaid
stateDiagram-v2
    [*] --> AGUARDANDO_RECEPCAO: totem emite
    AGUARDANDO_RECEPCAO --> EM_RECEPCAO: guichê chama
    EM_RECEPCAO --> AGUARDANDO_TRIAGEM: cadastro do paciente
    EM_RECEPCAO --> AGUARDANDO_RECEPCAO: não compareceu
    AGUARDANDO_TRIAGEM --> EM_TRIAGEM: triagem chama
    EM_TRIAGEM --> AGUARDANDO_TRIAGEM: devolvida
    EM_TRIAGEM --> AGUARDANDO_MEDICO: cor não vermelha, com especialidade
    EM_TRIAGEM --> AGUARDANDO_EMERGENCIA: vermelho
    AGUARDANDO_MEDICO --> EM_ATENDIMENTO: médico chama
    AGUARDANDO_EMERGENCIA --> EM_EMERGENCIA: médico chama da emergência
    EM_ATENDIMENTO --> FINALIZADO
    EM_EMERGENCIA --> FINALIZADO
    AGUARDANDO_RECEPCAO --> CANCELADO
    EM_RECEPCAO --> CANCELADO
    AGUARDANDO_TRIAGEM --> CANCELADO
    EM_TRIAGEM --> CANCELADO
    AGUARDANDO_MEDICO --> CANCELADO
    AGUARDANDO_EMERGENCIA --> CANCELADO
    FINALIZADO --> [*]
    CANCELADO --> [*]
```

Cada mudança de estado grava uma linha em `ticket_events` (de, para, operador, horário): é o histórico
de auditoria da senha.

## Concorrência

Vários operadores chamam senhas ao mesmo tempo. A garantia de que dois não recebem a mesma senha
vem do banco:

- As chamadas usam `SELECT ... FOR UPDATE SKIP LOCKED` ao escolher a próxima senha da fila: duas
  chamadas simultâneas nunca pegam a mesma linha.
- Cada transição trava a linha da senha (`FOR UPDATE`), e a chamada da recepção trava também a linha
  do guichê, o que serializa chamadas do mesmo guichê.
- O serviço recusa uma segunda chamada enquanto há um atendimento aberto: um guichê atende uma senha
  por vez, e um médico atende um paciente por vez (conferido na mesma transação da chamada).
- A senha tem uma coluna de **versão** para detectar alteração concorrente.
- Restrições `CHECK` e índices parciais garantem invariantes do fluxo (por exemplo, status que exigem
  paciente, prioridade ou médico preenchidos; no máximo um dia de atendimento aberto).

Os testes de concorrência (`backend/test/concorrencia.test.ts`) exercitam esses cenários contra um
PostgreSQL real.

## Tempo real

Os serviços não falam com o Socket.io. Eles publicam **eventos de domínio** no barramento, e só
**depois do `COMMIT`**, para nenhum cliente receber algo que não foi gravado. O módulo `realtime`
assina o barramento e emite os eventos aos clientes (veja [api.md](api.md#eventos-em-tempo-real)).

- Atualizações de fila são **agrupadas** (`SNAPSHOT_DEBOUNCE_MS`): várias mudanças seguidas geram uma
  única foto, e uma foto mais lenta nunca sobrepõe uma mais nova.
- O que sai pelo socket é **público** (a TV não faz login). Por isso a foto das filas enviada ao
  socket não leva prioridade, paciente nem médico; só senha, rótulo, estado e horários. A API de staff
  (`/api/filas`, `/api/fila-medica`) devolve os dados completos e exige login.

## Banco de dados

PostgreSQL 16. As migrações ficam em `backend/src/db/migrations`, aplicadas em ordem, **cada arquivo
em uma transação**, sob um *advisory lock* (duas instâncias não migram ao mesmo tempo). Elas rodam na
inicialização do servidor (`RUN_MIGRATIONS=true`) ou por `npm run migrate`.

| Migração | O que faz |
|---|---|
| 001 | tabelas de senhas, pacientes, eventos e médicos; enums e índices |
| 002 a 004 | guichê obrigatório na chamada, cadastros de guichês e salas, médicos ligados a salas |
| 005 | operadores e perfis |
| 006 | tipos de sala |
| 007 | estados da sala de emergência (arquivo separado: valor novo de enum não pode ser usado na mesma transação) |
| 008 | especialidades, atendimento preferencial e fila médica por especialidade |
| 009 | dia de atendimento |
| 010 | arquivamento de cadastros com histórico |
| 011 | pausa do operador |

Nunca edite uma migração já aplicada: crie uma nova, com o próximo número.

## Autenticação e autorização

- Login por usuário e senha. A senha é guardada como hash **scrypt** com sal por usuário.
- Sessão em cookie `httpOnly` (`sameSite=lax`), armazenada no PostgreSQL (tabela `user_sessions`, criada
  pelo próprio servidor). A sessão é recarregada do banco a cada requisição, então desativar um
  operador ou pausá-lo vale na hora.
- Quatro perfis: Recepção, Triagem, Médico e Administrador. As rotas usam guardas por perfil
  (`exigirLogin`, `exigirPapel`). O operador de cada ação vem da **sessão**, nunca de um cabeçalho
  informado pelo cliente. O médico só age sobre o próprio atendimento.
- Limite de 15 tentativas erradas de login a cada 15 minutos por endereço. O corpo das requisições é
  limitado a 10 KB.
- `SESSION_SECRET` precisa ter 32 caracteres ou mais, e o servidor recusa valores de exemplo.

## Dados pessoais

O sistema guarda, por paciente: CPF, nome, data de nascimento e telefone, **em texto no banco**. Ao
operar com dados reais, considere a Lei Geral de Proteção de Dados (LGPD):

- use HTTPS (`COOKIE_SECURE=true`) e restrinja o acesso à rede interna;
- proteja o disco e os backups do PostgreSQL (criptografia em repouso);
- defina por quanto tempo os dados são mantidos e como são apagados;
- a TV e o socket público **não** expõem dados do paciente (nem nome, nem CPF, nem prioridade).

O sistema não substitui uma avaliação de conformidade da sua instituição.

## Frontend

Páginas estáticas, sem framework e sem etapa de build:

- `assets/tema.css` e `assets/menu.*`: tema, componentes e o menu com o painel do usuário (status e pausa);
- `operador/operador.js`: núcleo das telas de operação (sessão, API, avisos, modal de confirmação,
  filas) e `operador/mascaras.js`: máscaras e validações de CPF, data e telefone;
- `tv/` mostra as chamadas e, ocioso, uma apresentação de slides lida de `tv/midia/midia.json`;
- `cadastros/` e `dashboard/` usam o DataTables (via CDN, versão fixa e com verificação de integridade)
  nas tabelas.

## Testes

`npm test` roda os dois pacotes:

- **Backend:** testes de integração contra um PostgreSQL real, cada arquivo em um *schema* temporário
  que é apagado ao final (`TEST_DATABASE_URL`, ou `DATABASE_URL` se não houver). Cobrem o domínio, o
  fluxo completo, a concorrência, cadastros, painel, login e perfis, dia de atendimento, pausa e o
  alerta de emergência de ponta a ponta pelo socket. Sem URL de banco, os testes de integração são
  ignorados.
- **Frontend:** confere a sintaxe de todo o JavaScript das páginas.
