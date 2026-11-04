# Fila de atendimento clínico

Sistema de filas em tempo real para a jornada do paciente em uma unidade de saúde:
**totem → recepção (guichê) → triagem → consultório (médico)**, com TV na sala de espera, painel
gerencial e cadastros. A classificação de risco segue cores (Emergência, Muito urgente, Urgente, Pouco
urgente e Não urgente), com sala de emergência, atendimento preferencial e filas por especialidade.

Node.js 22, TypeScript, Express 5, Socket.io e PostgreSQL 16. Monorepo com `backend` e `frontend`.

| | |
|:--|:--|
| <img src="docs/imagens/totem.png" alt="Totem" width="420"><br>**Totem**: o paciente retira a senha | <img src="docs/imagens/tv.png" alt="TV da sala de espera" width="420"><br>**TV**: chamadas ao vivo e apresentação de slides |
| <img src="docs/imagens/recepcao.png" alt="Recepção" width="420"><br>**Recepção**: chamar, cadastrar e enviar | <img src="docs/imagens/triagem.png" alt="Triagem" width="420"><br>**Triagem**: especialidade e prioridade |
| <img src="docs/imagens/painel.png" alt="Painel gerencial" width="420"><br>**Painel gerencial**: indicadores, equipe e dia | <img src="docs/imagens/cadastros.png" alt="Cadastros" width="420"><br>**Cadastros**: guichês, salas, médicos e operadores |

## Funcionalidades

- **Totem** com atendimento geral e preferencial (idosos, gestantes, lactantes, pessoas com deficiência e autistas).
- **Recepção** com cadastro do paciente: máscaras, validação de CPF e preenchimento automático de quem já é cadastrado.
- **Triagem** pela cor, com tempo máximo de espera por cor e aviso de atraso para reavaliação.
- **Sala de emergência**: o vermelho sai da fila comum, com alerta em tela cheia e som na TV.
- **Fila médica por especialidade**: a cor manda e, dentro dela, o atendimento preferencial passa à frente.
- **TV da sala de espera**: chamadas ao vivo e, ocioso, apresentação de slides e vídeos configurável.
- **Painel gerencial**: filas, tempos, equipe logada e em pausa, e **início e fim do dia** de atendimento.
- **Pausa do operador**: quem está em pausa não chama pacientes.
- **Cadastros** de guichês, salas, especialidades, médicos e operadores, com exclusão segura (cadastro com histórico é arquivado).
- **Login por perfil** (Recepção, Triagem, Médico e Administrador) e **histórico completo** de cada senha.

## Início rápido (Docker)

Requisitos: Docker com Docker Compose.

```bash
git clone <url-do-repositório>
cd fila-atendimento

cp .env.example .env        # no Windows: copy .env.example .env
```

Edite o `.env` e defina **pelo menos** estes três valores:

| Variável | O que colocar |
|---|---|
| `POSTGRES_PASSWORD` | uma senha para o banco |
| `SESSION_SECRET` | 32+ caracteres aleatórios. Gere com `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ADMIN_SENHA` | a senha do administrador (8+ caracteres) |

Depois, suba tudo:

```bash
docker compose up -d --build
```

Abra **http://localhost:3001** e entre com o usuário `ADMIN_USUARIO` (padrão `admin`) e a senha que você
definiu em `ADMIN_SENHA`. O administrador só é criado se ainda não existir nenhum operador.

### Primeiros passos no sistema

O banco começa só com as quatro especialidades padrão (Clínica geral, Pediatria, Ortopedia e
Ginecologia). Para atender, monte a estrutura:

1. Em **Cadastros**, crie pelo menos um **guichê**, uma **sala** (consultório), um **médico** (com
   especialidade e sala) e os **operadores** de cada perfil (recepção, triagem e médico, este ligado ao
   médico cadastrado).
2. Em **Painel**, clique em **Iniciar o dia**: sem isso o totem não emite senhas.
3. Siga o fluxo: retire a senha no `/totem/`, chame e cadastre na recepção, defina a prioridade na
   triagem e atenda no consultório. Deixe a `/tv/` aberta em outra tela (clique em **Ativar som** uma vez).

## Sem Docker

Requisitos: Node 22.9 ou superior e um PostgreSQL 16.

```bash
npm install                 # instala backend e frontend (npm workspaces)
cp .env.example .env        # ajuste DATABASE_URL, SESSION_SECRET e ADMIN_SENHA
npm run migrate             # aplica as migrações
npm run build && npm start  # compila e sobe o backend, que também serve as telas
```

## Configuração

Todas as variáveis estão comentadas no [`.env.example`](.env.example). As principais:

| Variável | Padrão | Para quê |
|---|---|---|
| `SESSION_SECRET` | obrigatória | segredo da sessão (32+ caracteres; o servidor recusa o valor de exemplo) |
| `ADMIN_USUARIO`, `ADMIN_SENHA` | | administrador criado na 1ª execução, se não houver operadores |
| `POSTGRES_PASSWORD` | obrigatória no Docker | senha do banco do `docker compose` |
| `DATABASE_URL` | obrigatória sem Docker | conexão com o PostgreSQL |
| `PORT` | `3001` | porta do servidor |
| `APP_BIND`, `APP_PORT` | `127.0.0.1`, `3001` | Docker: endereço e porta publicados. `0.0.0.0` libera a rede |
| `COOKIE_SECURE` | `false` | `true` quando o acesso for por HTTPS |
| `SESSION_TTL_MINUTES` | `480` | duração da sessão |
| `RUN_MIGRATIONS` | `true` | aplica as migrações ao iniciar |
| `CORS_ORIGIN` | `*` (Docker: `http://localhost:5173`) | origem do Socket.io, só importa se o frontend ficar em outro endereço |
| `SNAPSHOT_DEBOUNCE_MS` | `150` | agrupa atualizações de fila |
| `FRONTEND_DIR` | `frontend/public` | pasta das telas |
| `TEST_DATABASE_URL` | `DATABASE_URL` | banco dos testes de integração |

## Perfis e telas

Cada perfil cai na sua tela depois do login.

| Tela | Endereço | Quem usa |
|---|---|---|
| Totem | `/totem/` | Paciente (público) |
| TV da sala de espera | `/tv/` | Público (mostra só senha, guichê, sala e médico) |
| Login | `/login/` | Público |
| Recepção | `/operador/recepcao.html` | Recepção, Administrador |
| Triagem | `/operador/triagem.html` | Triagem, Administrador |
| Consultório | `/operador/medico.html` | Médico |
| Painel gerencial | `/dashboard/` | Administrador |
| Cadastros | `/cadastros/` | Administrador |
| Início | `/` | Página inicial, com as telas de cada perfil |

| Ação | Recepção | Triagem | Médico | Administrador |
|---|:-:|:-:|:-:|:-:|
| Emitir senha (totem) | público | público | público | público |
| Chamar e cadastrar na recepção | ✔ | | | ✔ |
| Chamar e definir prioridade na triagem | | ✔ | | ✔ |
| Chamar e finalizar atendimento médico | | | ✔ (só o próprio) | |
| Cancelar senha | ✔ | ✔ | | ✔ |
| Ver filas, senhas e cadastros | ✔ | ✔ | ✔ | ✔ |
| Pausar o próprio atendimento | ✔ | ✔ | ✔ | ✔ |
| Cadastros, operadores, painel e dia de atendimento | | | | ✔ |

## Testes

```bash
npm test                    # backend (integração, PostgreSQL real) e frontend (sintaxe das páginas)
npm run test:backend
npm run test:frontend
```

Os testes de integração do backend usam um *schema* temporário no banco de `TEST_DATABASE_URL` (ou
`DATABASE_URL`) e o apagam ao final. Sem nenhum dos dois, eles são ignorados.

## Estrutura do projeto

```
fila-atendimento/                  monorepo (npm workspaces)
├── package.json                   raiz: workspaces e scripts
├── backend/                       API, tempo real e banco (TypeScript)
│   ├── src/
│   │   ├── http/                  rotas, validação, sessão e guardas por perfil
│   │   ├── services/              casos de uso
│   │   ├── repositories/          SQL
│   │   ├── domain/                regras: estados, prioridade, ordenação, CPF, pausa
│   │   ├── events/  realtime/     barramento de eventos e Socket.io
│   │   ├── auth/  config/         senha (scrypt) e variáveis de ambiente
│   │   └── db/                    pool e migrações (001 a 011)
│   └── test/                      testes de domínio, fluxo, concorrência, cadastros, painel, login, dia, pausa e alerta
├── frontend/                      telas em HTML, CSS e JS puros, servidas pelo backend
│   ├── public/                    totem, tv (com midia/), login, inicio, operador, cadastros, dashboard, assets
│   └── scripts/checar-sintaxe.js  conferência de sintaxe das páginas
├── docs/                          documentação (veja abaixo) e capturas de tela
├── Dockerfile                     imagem única: compila o backend e inclui o frontend
└── docker-compose.yml             banco + aplicação
```

## Documentação

| Documento | Para quem |
|---|---|
| [Guia de uso](docs/guia-de-uso.md) | atendentes: como usar cada tela |
| [Regras de negócio](docs/regras-de-negocio.md) | o que o sistema decide, e por quê |
| [Arquitetura](docs/arquitetura.md) | desenvolvedores: camadas, banco, tempo real, segurança |
| [Referência da API](docs/api.md) | integrações: rotas, erros e eventos em tempo real |
| [Apresentação da TV](frontend/public/tv/midia/LEIA-ME.md) | TI: como trocar os slides e vídeos |
| [Como contribuir](CONTRIBUTING.md) | quem vai alterar o código |

## Segurança

- Senhas guardadas com **scrypt**. Sessão em cookie `httpOnly`, guardada no PostgreSQL; desativar ou
  pausar um operador vale na hora.
- Limite de 15 tentativas erradas de login a cada 15 minutos por endereço.
- O `.env` não vai para o repositório. **Nunca** publique `SESSION_SECRET` nem as senhas.
- Em produção: use HTTPS com `COOKIE_SECURE=true` e mantenha o banco fora da internet.

**Dados pessoais:** o sistema guarda CPF, nome, data de nascimento e telefone dos pacientes. Veja as
recomendações de proteção (LGPD) em [arquitetura.md](docs/arquitetura.md#dados-pessoais).

### Limitações conhecidas

- Dentro do Docker, o servidor vê os acessos vindos da mesma máquina como um único endereço, então o
  limite de tentativas de login vale para o conjunto, e não para cada pessoa.
- O socket da TV não exige login; ele só envia senha, guichê, sala e o nome do médico.
- O cadastro do paciente por CPF atualiza o nome e os dados de um CPF que já existe.
- A apresentação da TV é configurada por arquivo (`midia.json`); não há tela de envio de arquivos.
- As tabelas dos cadastros e do painel usam o DataTables por CDN, então precisam de internet para ordenar e paginar (sem ela, mostram todas as linhas).

## Solução de problemas

| Sintoma | Causa provável e solução |
|---|---|
| `docker compose` pede `POSTGRES_PASSWORD` | o `.env` não existe ou está sem essa variável. Copie o `.env.example` e preencha |
| O app reinicia sozinho e o log fala em `SESSION_SECRET` | o segredo tem menos de 32 caracteres ou é o valor de exemplo. Gere um novo |
| Totem mostra "Atendimento ainda não iniciado" | o dia está fechado. Em **Painel**, clique em **Iniciar o dia** |
| Não consigo entrar como administrador | o administrador do `.env` só é criado quando não existe nenhum operador, e depois disso mudar `ADMIN_SENHA` não altera a senha. Outro administrador pode redefinir em **Cadastros → Operadores → Redefinir senha**. Se for o único e a senha foi perdida, não há recuperação pela tela: é preciso alterar o banco |
| Login recusado por "muitas tentativas" | espere 15 minutos |
| Porta 3001 ou 5433 em uso | mude `APP_PORT` ou `POSTGRES_HOST_PORT` no `.env` |
| A TV não toca o aviso de chamada | clique em **Ativar som** uma vez (exigência dos navegadores) |
| Mudei slides ou vídeos da TV e nada mudou | a pasta `frontend/public` vai dentro da imagem: rode `docker compose up -d --build app` |

## Contribuir

Veja [CONTRIBUTING.md](CONTRIBUTING.md).

## Licença

A definir pelo mantenedor do projeto.
