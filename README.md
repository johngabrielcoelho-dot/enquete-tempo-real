# Enquete em tempo real

Crie uma enquete, compartilhe o link e veja o gráfico de resultados mudar **ao vivo** a cada voto.

Também tem um **quiz no estilo Kahoot**: o apresentador projeta as perguntas, a turma entra com um PIN pelo celular, escolhe um apelido e responde. Quem acerta mais rápido ganha mais pontos, e no fim aparece o pódio.

- **API** (`api/`): Node, Express 5, TypeScript e Socket.IO
- **Front-end** (`web/`): HTML, CSS, TypeScript, Vite e Chart.js

```
enquete-tempo-real/
├── api/                 # API REST + Socket.IO (porta 3000)
│   ├── src/app.ts       # rotas e eventos em tempo real
│   ├── src/store.ts     # armazenamento das enquetes (hoje em memória)
│   ├── src/quiz.ts      # regras do quiz: fases, pontos e ranking (em memória)
│   ├── src/quizServer.ts # rotas e eventos em tempo real do quiz
│   ├── src/server.ts    # ponto de entrada
│   └── test/            # testes (Vitest + Supertest + socket.io-client)
├── web/                 # front-end (porta 5173 em dev)
│   ├── index.html       # tela 1: criar enquete
│   ├── vote.html        # tela 2: votar (?id=...)
│   ├── result.html      # tela 3: resultado ao vivo (?id=...)
│   ├── quiz.html        # quiz: criar as perguntas
│   ├── host.html        # quiz: tela do apresentador (?id=...)
│   ├── play.html        # quiz: tela do jogador (?pin=...)
│   ├── src/             # TypeScript e CSS das telas
│   └── test/
├── HANDOFF.md           # passagem de bastão entre as etapas
└── README.md
```

## Como rodar

Pré-requisito: **Node 22.12 ou mais novo** (desenvolvido com o Node 24). Não precisa de banco, Docker nem variáveis de ambiente: por enquanto os dados ficam em memória.

> O Vite roda a partir do Node 20.19, mas os testes (Vitest 5) exigem o Node 22.12.

As dependências são instaladas **dentro de `api/` e de `web/`**, e não na raiz. Use dois terminais:

```bash
# Terminal 1: API em http://localhost:3000
cd api
npm install
npm run dev

# Terminal 2: front em http://localhost:5173
cd web
npm install
npm run dev
```

Abra **http://localhost:5173**, crie uma enquete, abra o link de resultado em uma aba e o de votação em outra. Ao votar, o gráfico muda sozinho na outra aba.

As portas **3000** e **5173** precisam estar livres.

> Se o `npm install` em `web/` avisar que o script de instalação do `esbuild` foi bloqueado (`allow-scripts`), pode ignorar. No Vite 8 o esbuild é opcional e o projeto funciona sem ele.

> Em desenvolvimento, o Vite repassa `/api` e `/socket.io` para a API (veja `web/vite.config.ts`). Por isso o front só usa caminhos relativos e não há problema de CORS.

### Scripts

| Pasta | Comando         | O que faz                                    |
| ----- | --------------- | -------------------------------------------- |
| api   | `npm run dev`   | API com recarga automática (tsx watch)       |
| api   | `npm test`      | Testes das rotas e do Socket.IO              |
| api   | `npm run lint`  | ESLint                                       |
| api   | `npm run build` | Compila para `api/dist/`                     |
| api   | `npm start`     | Roda a versão compilada (`dist/server.js`)   |
| web   | `npm run dev`   | Servidor de desenvolvimento do Vite          |
| web   | `npm test`      | Testes das funções auxiliares                |
| web   | `npm run lint`  | ESLint                                       |
| web   | `npm run build` | Checa os tipos e gera os estáticos em `web/dist/` |

### Variáveis de ambiente

| Variável           | Onde          | Padrão                  | Para quê |
| ------------------ | ------------- | ----------------------- | -------- |
| `PORT`             | api           | `3000`                  | Porta da API |
| `CORS_ORIGIN`      | api           | `*`                     | Origem permitida no CORS (HTTP e Socket.IO) |
| `API_PROXY_TARGET` | web (dev)     | `http://localhost:3000` | Para onde o Vite repassa `/api` e `/socket.io` |
| `VITE_API_URL`     | web (build)   | vazio (mesma origem)    | Só se a API ficar em **outro domínio**. Ex.: `https://api.exemplo.com` |

## API

Todas as respostas são JSON. Erros vêm no formato `{ "error": "mensagem" }`.

### `GET /health`

Verifica se a API está no ar.

```json
{ "status": "ok" }
```

### `POST /api/polls`: criar enquete

Exige uma pergunta e pelo menos 2 opções, todas como texto não vazio. Os espaços nas pontas são removidos.

Requisição:

```json
{
  "question": "Qual linguagem a turma prefere?",
  "options": ["TypeScript", "Python", "Go"]
}
```

Resposta **201 Created**:

```json
{
  "id": "6b85309c-7d76-4ce4-ac8e-6831f9cadf58",
  "question": "Qual linguagem a turma prefere?",
  "options": [
    { "id": "b293d8f9-a873-4e37-a033-3dd799d9bcf0", "text": "TypeScript", "votes": 0 },
    { "id": "c7396b57-fabf-4db3-9c6a-b53f86246819", "text": "Python", "votes": 0 },
    { "id": "73a11c52-8f18-40e9-96f4-9518ef1e4521", "text": "Go", "votes": 0 }
  ]
}
```

Resposta **400 Bad Request** (dados inválidos ou JSON malformado):

```json
{ "error": "Envie \"question\" e pelo menos 2 \"options\"." }
```

### `GET /api/polls/:id`: buscar enquete

Resposta **200 OK**: a enquete no mesmo formato acima, com os votos atuais.

Resposta **404 Not Found**:

```json
{ "error": "Enquete não encontrada." }
```

### `POST /api/polls/:id/vote`: votar

Requisição:

```json
{ "optionId": "c7396b57-fabf-4db3-9c6a-b53f86246819" }
```

Resposta **204 No Content** (sem corpo). A atualização chega pelo Socket.IO.

Resposta **404 Not Found** (enquete ou opção inexistente):

```json
{ "error": "Enquete ou opção não encontrada." }
```

### Exemplos com curl

```bash
curl -X POST http://localhost:3000/api/polls -H "Content-Type: application/json" -d "{\"question\":\"Café ou chá?\",\"options\":[\"Café\",\"Chá\"]}"
```

```bash
curl http://localhost:3000/api/polls/<id>
```

```bash
curl -X POST http://localhost:3000/api/polls/<id>/vote -H "Content-Type: application/json" -d "{\"optionId\":\"<optionId>\"}"
```

## Tempo real (Socket.IO)

O Socket.IO usa o caminho padrão `/socket.io`.

| Direção            | Evento         | Dados                                           |
| ------------------ | -------------- | ----------------------------------------------- |
| cliente → servidor | `poll:join`    | `{ "pollId": "..." }`. Responde com um *ack* vazio quando o cliente já está na sala |
| servidor → cliente | `votes:update` | `{ "pollId": "...", "options": [ { "id", "text", "votes" } ] }` |

O cliente entra na "sala" da enquete com `poll:join`. A cada voto, todos os clientes dessa sala recebem `votes:update` com a contagem completa.

```ts
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000');
socket.on('connect', async () => {
  await socket.emitWithAck('poll:join', { pollId });
});
socket.on('votes:update', ({ options }) => console.log(options));
```

## Quiz (estilo Kahoot)

### Como jogar

1. Em **Quiz**, monte as perguntas (de 1 a 50, cada uma com 2 a 4 respostas) e marque a certa de cada uma.
2. Ao criar, abre a **tela do apresentador** com um **PIN** de 6 números. Projete essa tela.
3. Os jogadores abrem **Entrar com PIN** (`/play.html`) e digitam o PIN, ou usam o link copiado da tela do apresentador. Depois escolhem um apelido.
4. O apresentador clica em **Começar**. Cada pergunta aparece na tela dele e no celular dos jogadores, com as cores e formas do Kahoot (▲ ◆ ● ■).
5. A pergunta encerra **sozinha quando todos respondem**, ou quando o apresentador clica em **Encerrar respostas**. Não há cronômetro.
6. Depois de cada pergunta, a tela do apresentador mostra a resposta certa, quantos escolheram cada opção e o placar. O jogador vê **só se acertou ou errou** e quantos pontos ganhou: o celular dele nunca recebe qual é a resposta certa.
7. No fim, o apresentador mostra o **pódio** e cada jogador vê a própria colocação.

**Pontos:** quem acerta ganha de 1000 pontos (resposta na hora) a 500 pontos (20 segundos ou mais). Errar ou não responder vale 0.

**Quem pode apresentar:** só o navegador que criou o quiz. Ele guarda o `hostToken` no `localStorage`. O jogador fica guardado no `sessionStorage` da aba: se recarregar a página, volta como o mesmo jogador. Em outra aba, entra como um jogador novo.

### API do quiz

#### `POST /api/quizzes`: criar quiz

```json
{
  "title": "Revisão de matemática",
  "questions": [
    { "text": "Quanto é 7 × 8?", "options": ["54", "56", "64"], "correctOption": 1 }
  ]
}
```

`title` é opcional (padrão: `"Quiz"`). `correctOption` é a **posição** (começando em 0) da resposta certa.

Resposta **201 Created**. O `hostToken` funciona como a senha do apresentador, e só quem cria o recebe:

```json
{ "id": "…", "pin": "482913", "hostToken": "…" }
```

Resposta **400 Bad Request** se faltar pergunta, se alguma tiver menos de 2 ou mais de 4 opções ou se `correctOption` for inválido.

#### `GET /api/quizzes/pin/:pin`: achar quiz pelo PIN

Resposta **200 OK** (sem as perguntas): `{ "pin": "482913", "title": "Revisão de matemática", "phase": "lobby" }`. Resposta **404** se o PIN não existir.

### Tempo real do quiz (Socket.IO)

| Direção            | Evento          | Dados |
| ------------------ | --------------- | ----- |
| cliente → servidor | `host:join`     | `{ quizId, hostToken }`. O *ack* é `{}`, ou `{ error }` se o token não bater |
| cliente → servidor | `host:action`   | `{ quizId, hostToken, action }`, com `action` igual a `"start"`, `"close"` ou `"next"` |
| cliente → servidor | `player:join`   | `{ pin, name }` para entrar ou `{ pin, playerId }` para voltar. O *ack* é `{ playerId }` ou `{ error }` |
| cliente → servidor | `player:answer` | `{ pin, playerId, option }`, em que `option` é a posição da resposta |
| servidor → cliente | `quiz:state`    | O estado completo do jogo, enviado a cada mudança. O apresentador e cada jogador recebem **versões diferentes** |

As fases são `lobby` → `question` → `reveal` → (`question` → `reveal` …) → `finished`. Só a versão do apresentador traz `correctIndex`, `counts` e `ranking`, e só na fase `reveal` ou `finished`. A do jogador traz `result: { answered, correct, points }`, a pontuação e a colocação dele.
