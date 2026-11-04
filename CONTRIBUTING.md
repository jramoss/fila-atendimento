# Como contribuir

Obrigado por querer ajudar. Este guia resume como rodar o projeto, o que conferir antes de enviar uma
alteração e as convenções adotadas.

## Preparar o ambiente

Requisitos: Node 22.9 ou superior, npm e um PostgreSQL 16 (ou Docker).

```bash
npm install
cp .env.example .env        # preencha POSTGRES_PASSWORD, SESSION_SECRET e ADMIN_SENHA
                            # (se mudar POSTGRES_PASSWORD, use a mesma senha no DATABASE_URL)
docker compose up -d db     # só o banco, em 127.0.0.1:5433
npm run migrate
npm run dev                 # compila o backend em modo observação (outro terminal: npm start)
```

Para os testes de integração, aponte `TEST_DATABASE_URL` (ou `DATABASE_URL`) para um banco de
desenvolvimento. Cada arquivo de teste cria um *schema* temporário e o apaga ao final.

## Antes de enviar uma alteração

```bash
npm test                    # backend (compila e roda) e frontend (sintaxe das páginas)
```

- Todos os testes devem passar.
- Mudou comportamento? Acrescente ou ajuste um teste em `backend/test`.
- Mudou uma regra, rota ou tela? Atualize a documentação em `docs/` e o README.
- Mudou uma tela? Confira no navegador, em computador e celular (sem rolagem horizontal).

## Convenções

- **Idioma:** código de negócio, mensagens ao usuário e documentação em português do Brasil.
- **Backend:** controllers só validam e respondem; regras ficam em `services/` e `domain/`; SQL fica em
  `repositories/`. Valide toda entrada com `zod`.
- **Banco:** nunca edite uma migração já aplicada. Crie `backend/src/db/migrations/NNN_nome.sql` com o
  próximo número. Valor novo de enum precisa de um arquivo à parte (não pode ser usado na mesma transação).
- **Frontend:** HTML, CSS e JS puros, sem build. Reutilize os tokens de `assets/tema.css`. Não mude ids
  nem nomes de campos sem ajustar os scripts. Toda saída de texto vinda do servidor entra por
  `textContent`, nunca por `innerHTML`.
- **Segredos:** nunca versione `.env`, senhas, chaves ou dados reais de pacientes. Em exemplos, use
  dados fictícios.
- **Dependências:** de CDNs, só as já usadas, com versão fixa e verificação de integridade.

## Commits

Mensagens curtas, no imperativo, em português, explicando o **porquê** quando não for óbvio:

```
Arquiva cadastro com histórico em vez de recusar a exclusão
```

Mude uma coisa por commit sempre que possível.

## Dúvidas e problemas

Abra uma *issue* descrevendo o que você esperava, o que aconteceu e como reproduzir. Não inclua dados
reais de pacientes nem credenciais.
