# Secretaria IA

SaaS multi-empresa de atendimento automatizado. O cliente conecta o WhatsApp e o Instagram
Direct, uma secretaria de IA conduz todo o atendimento e, quando necessário, transfere para uma
fila onde vários atendentes humanos podem assumir e encaminhar conversas.

---

## Como está organizado

| Camada | Onde fica | O que faz |
| --- | --- | --- |
| Painel + API | `src/app` | Next.js 15 (App Router), Server Actions, webhooks, SSE |
| Multi-tenant | `src/lib/guards.ts` | Toda query de domínio passa por `companyId` |
| Canais | `src/channels` | Evolution API, Z-API, WhatsApp Oficial (Meta), Instagram Direct |
| Motor da IA | `src/ai` | Prompt, embeddings, transcrição, visão, tools e handoff |
| Atendimento | `src/services` | Entrada, saída, mídia, atribuição e transferência |
| Fila | `src/queue` | BullMQ — mídia, respostas da IA, sync de canal, indexação |
| Banco | `prisma/schema.prisma` | PostgreSQL via Prisma |

### Fluxo de uma mensagem

```
Contato manda mensagem (texto, áudio, foto ou documento)
   ↓
POST /api/webhooks/{provider}/{webhookToken}
   ↓  provider.parseWebhook() normaliza o payload
handleInboundMessage()  → grava contato, conversa e mensagem
   ↓  publica evento SSE (inbox atualiza na hora)
   │
   ├─ tem mídia? → enqueueMediaProcessing()
   │     ↓  baixa o arquivo, guarda e interpreta
   │     ↓  áudio → transcrição | imagem → descrição + OCR | PDF → texto
   │     └─ só então libera a resposta
   │
   └─ enqueueAiReply()  → job com debounce por conversa
         ↓
      worker: generateReply()  → base de conhecimento + OpenAI
         ↓  "digitando..." e pausa proporcional ao texto
      sendMessage()  → provider.send() entrega ao contato
         ↓  se a IA chamou transferir_para_humano → conversa vai para a fila
```

O **debounce** existe porque o contato costuma mandar 3–4 mensagens picotadas. O job usa
`jobId` fixo por conversa: enquanto não executa, é substituído. A IA responde uma vez só, já com
tudo no contexto.

A **mídia bloqueia a resposta de propósito**: `generateReply` devolve `null` enquanto houver
mensagem com `mediaStatus = PENDING`. Sem isso a secretaria responderia ao rótulo
`[áudio recebido]` em vez do que a pessoa efetivamente falou.

---

## Papéis

| Papel | Alcance |
| --- | --- |
| `SUPERADMIN` | Opera o SaaS. Não pertence a nenhuma empresa. Cadastra a chave da OpenAI, os planos e gerencia as empresas. |
| `OWNER` | Dono da empresa. Acesso total, inclusive remover canais. |
| `ADMIN` | Configura a secretaria, o treinamento, os canais e a equipe. |
| `AGENT` | Só o inbox: assume, responde, encaminha e encerra atendimentos. |

A chave da OpenAI e o servidor de WhatsApp por QR code ficam **apenas** em `/admin/integracoes`,
criptografados com AES-256-GCM. As credenciais dos canais de API oficial são de cada empresa e
ficam em `/canais`, também criptografadas.

---

## Como rodar

### 1. Pré-requisitos

- Node.js 20+
- Docker (ou um PostgreSQL 16 e um Redis 7 já disponíveis)

### 2. Subir banco e Redis

Com Docker:

```bash
docker compose up -d
```

**No Windows sem Docker** (instalação nativa, sem WSL):

```powershell
# PostgreSQL como serviço do Windows — sobe junto com a máquina
winget install --id PostgreSQL.PostgreSQL.16 `
  --custom "--unattendedmodeui minimal --superpassword postgres --serverport 5432"

# Redis: não há build oficial para Windows. Use a portátil, que não precisa
# de instalador nem de permissão de administrador.
# https://github.com/redis-windows/redis-windows/releases
# Extraia para %LOCALAPPDATA%\secretaria-ia\redis
```

Depois, `.\scripts\dev-local.ps1` sobe Redis, painel e worker de uma vez.

### 3. Configurar o ambiente

```bash
cp .env.example .env
```

Gere as duas chaves e cole no `.env`:

```bash
openssl rand -base64 32   # AUTH_SECRET
openssl rand -base64 32   # APP_ENCRYPTION_KEY
```

> `APP_ENCRYPTION_KEY` protege as credenciais dos canais e a chave da OpenAI. **Trocar essa chave
> invalida tudo que já foi salvo** — guarde-a junto com os backups do banco.

### 4. Criar o schema e popular

```bash
npm install
npm run db:push
npm run db:seed
```

O seed cria os planos, o superadmin e uma empresa de demonstração:

| Acesso | E-mail | Senha |
| --- | --- | --- |
| Superadmin | `admin@secretaria.ia` | `admin123` |
| Dono da empresa demo | `demo@empresa.com.br` | `demo123` |
| Atendente demo | `atendente@empresa.com.br` | `demo123` |

Troque essas senhas antes de qualquer uso real.

### 5. Rodar

Dois processos, em terminais separados:

```bash
npm run dev          # painel em http://localhost:3000
npm run dev:worker   # processa as respostas da IA
```

**O worker é obrigatório.** Sem ele as mensagens chegam e ficam gravadas, mas a secretaria nunca
responde.

> **Ao mexer no `schema.prisma`, reinicie os dois processos.** O `db:push` altera o banco e
> regenera o client, mas os processos já rodando continuam com o client antigo em memória: campos
> novos voltam como `undefined` e aparecem na tela como `NaN`. O banco está certo, o processo é
> que está velho.

> **Não rode `npm run build` com o `npm run dev` ligado.** Os dois escrevem em `.next` e o build
> sobrescreve os assets que o dev está servindo — a página abre sem CSS. Para conferir se o build
> passa, use `npm run build:check`, que compila em `.next-build` e não encosta no dev.

### 6. Primeiro uso

1. Entre como superadmin e cadastre a chave da OpenAI em **Integrações**. Ela é validada contra a
   API antes de ser salva. Gere em <https://platform.openai.com/api-keys> (exige crédito na conta;
   a partir de US$ 5). Na mesma tela, cadastre o **servidor de WhatsApp por QR code** (URL da
   Evolution Go + `GLOBAL_API_KEY`) — sem ele as empresas só conseguem conectar canais de API
   oficial.
2. Entre como a empresa, vá em **Treinamento** e cadastre o que a secretaria precisa saber.
3. Ajuste personalidade, horários e regras de transferência em **Secretaria IA**.
4. Conecte um canal em **Canais**.

---

## Conectando cada canal

A URL de webhook aparece pronta no card de cada canal, já com um token aleatório no path — é ele
que impede que alguém injete mensagens em um canal alheio.

### WhatsApp por QR code (Evolution Go) — hospedado pela plataforma

O único canal em que o cliente não preenche nada. Ele escolhe **WhatsApp (QR code)**, dá um nome
ao canal e o QR aparece na tela; é só apontar a câmera.

Por trás disso, o sistema fala com o servidor Evolution Go cadastrado pelo superadmin em
**Integrações**: cria a instância (`POST /instance/create`, autenticado pela `GLOBAL_API_KEY`),
sobe o cliente e registra o webhook (`POST /instance/connect`) e busca o QR
(`GET /instance/qr`). Remover o canal apaga a instância no servidor junto.

A `GLOBAL_API_KEY` abre **todas** as instâncias do servidor, e por isso nunca sai da camada de
plataforma: o canal da empresa guarda apenas o token da instância dela, que só enxerga o próprio
número.

> O QR **não existe** no instante em que a conexão começa: `POST /instance/connect` sobe o cliente
> em background e retorna na hora. Por isso a tela reconsulta em laço — o que também mantém a
> imagem válida, já que o código gira sozinho a cada ~40 segundos.

> A Evolution Go exige licença ativa. Sem ela, o servidor responde `503 LICENSE_REQUIRED` em toda
> a API e nenhum canal conecta.

### Evolution API (WhatsApp, self-hosted)

Informe a URL da sua Evolution, a `AUTHENTICATION_API_KEY` e o nome da instância. O sistema cria a
instância se ela ainda não existir, registra o webhook sozinho e mostra o QR code na tela.

### Z-API (WhatsApp, SaaS)

Informe o ID e o token da instância (e o Client-Token, se você ativou a proteção de conta). Os
webhooks de mensagem, status e conexão são registrados automaticamente. O QR code aparece na tela.

### WhatsApp Oficial (Meta Cloud API)

Informe o Phone Number ID, o access token permanente e um Verify Token à sua escolha. No painel de
apps da Meta, cadastre a URL de webhook do card e use o mesmo Verify Token. Cadastre também o App
Secret aqui — com ele, cada webhook recebido tem a assinatura `X-Hub-Signature-256` validada.

Inscreva o app no campo `messages`.

### Instagram Direct

A conta precisa ser profissional e estar vinculada a uma página do Facebook. Informe o Instagram
Business ID e um Page Access Token com `instagram_manage_messages` e `pages_messaging`. O webhook
segue o mesmo formato da Meta. Inscreva o app no campo `messages` do objeto `instagram`.

> Em desenvolvimento, a Meta e os provedores precisam alcançar sua máquina. Use um túnel
> (`ngrok http 3000`) e coloque a URL pública em `APP_URL` antes de copiar o webhook.

---

## Áudio, imagem e documento

Não importa como a pessoa se comunica. O que chega vira texto que a IA entende — e que o
atendente humano também lê, sem precisar ouvir o áudio de novo.

| Recebido | Como é interpretado | O que a IA lê |
| --- | --- | --- |
| Áudio / mensagem de voz | Transcrição (`gpt-4o-mini-transcribe`, `language: pt`) | A fala do cliente, como se ele tivesse escrito |
| Vídeo | Mesma transcrição — a API extrai o áudio do container | O que foi falado + a legenda |
| Imagem / print | Visão com OCR: descreve a cena **e** transcreve todo texto visível | Valores, datas, códigos, número de pedido |
| Documento PDF ou texto | Extração da camada de texto | O conteúdo do arquivo |
| Figurinha | Visão | Descrição |

A legenda entra como contexto do modelo de visão: *"tá certo esse valor?"* muda completamente
o que interessa na foto. E o contexto do negócio (o campo **Sobre o negócio**) é passado junto,
para a leitura focar no que importa para aquela empresa.

**Quando falha, a IA sabe que falhou.** Um PDF digitalizado ou um áudio corrompido produzem
`[o cliente enviou um documento e não consegui interpretar (...)]` no contexto. O prompt manda ser
honesta e prática: pedir o dado específico que falta ou transferir — nunca fingir que viu.

O arquivo original fica guardado e é servido em `/api/media/{messageId}`, só para quem está logado
na empresa dona da mensagem. Não existe URL pública.

Cada tipo pode ser desligado por empresa em **Secretaria IA → Áudio, imagem e documentos**.
Desligar só afeta a interpretação: o arquivo continua sendo baixado e mostrado no inbox, porque o
atendente humano precisa dele de qualquer forma.

### Atendimento humanizado

Três coisas, todas configuráveis em **Secretaria IA → Naturalidade**:

- **Respostas quebradas** — o modelo é instruído a separar ideias com linha em branco, e cada
  bloco vira uma mensagem. Uma pessoa manda duas ou três mensagens curtas, não um bloco de oito
  linhas.
- **"Digitando..."** — enviado antes de cada mensagem, nos quatro canais.
- **Pausa proporcional** — o tempo que alguém levaria para escrever aquele texto, com piso de
  ~0,9s e teto configurável. Resposta instantânea denuncia o robô tanto quanto texto gigante de
  uma vez só.

O prompt também proíbe o que faz um atendimento soar automático: "prezado cliente", anunciar
"vou verificar para você" em vez de simplesmente fazer, repetir o nome a cada mensagem, e
markdown pesado.

---

## Como a secretaria decide transferir

Em ordem de custo, do mais barato ao mais caro:

1. **Palavra-chave** — se a mensagem contém "atendente", "humano" etc., transfere sem chamar o
   modelo.
2. **Limite de turnos** — depois de N respostas sem resolver (configurável, 0 desliga).
3. **Decisão do modelo** — a IA tem a ferramenta `transferir_para_humano` e é instruída a usá-la
   quando a resposta não estiver na base de conhecimento, quando houver reclamação séria ou quando
   o cliente demonstrar irritação.

Fora do horário de atendimento, a secretaria avisa antes de transferir. Se
`queueOutsideHours` estiver desligado, ela não enfileira — segue conduzindo até o expediente.

Quando um atendente assume, a IA para de responder naquela conversa. Isso vale mesmo para um job
já enfileirado: o worker relê o status antes de gerar a resposta.

---

## Multiatendimento

- **Assumir** — `updateMany` condicional garante que dois atendentes não peguem a mesma conversa.
  Quem chegar depois recebe "já foi assumido por Fulano".
- **Encaminhar** — passa para outro atendente da mesma empresa.
- **Nota interna** — fica na thread, visível só para a equipe, nunca vai para o contato.
- **Devolver para a IA** — a secretaria reassume a conversa.
- **Tempo real** — SSE em `/api/realtime`, por empresa. O servidor continua sendo a fonte de
  verdade: o cliente só pede refresh quando algo muda.

---

## Base de conhecimento

Cada item é embeddado com `text-embedding-3-small` e ranqueado por similaridade de cosseno em
memória na hora de responder. A base por empresa é pequena o suficiente para isso, e evita depender
da extensão `pgvector`.

Se algum cliente crescer a ponto de precisar de busca vetorial no banco, só
`src/ai/knowledge.ts` muda.

Sem embedding (falha na API, item recém-criado), a busca cai para sobreposição de termos — degrada,
mas não quebra.

---

## Planos e limites

Os limites são aplicados em runtime, não apenas exibidos:

| Limite | Onde é checado |
| --- | --- |
| Usuários | ao criar ou reativar alguém |
| Canais | ao conectar um canal |
| Itens de treinamento | ao cadastrar ou importar |
| Mensagens no mês | no worker, antes de a IA responder |

`-1` significa ilimitado. Estourar a cota de mensagens **não** bloqueia o recebimento — o cliente
nunca perde mensagem por causa de plano. O que acontece é a IA pausar e a conversa ir para a fila
humana.

O gateway de pagamento ainda não está integrado: a estrutura de planos e assinaturas existe, o
checkout não.

---

## Produção

```bash
npm run build
npm run start     # painel
npm run worker    # worker, em outro processo
```

Checklist:

- `APP_URL` com o domínio real (as URLs de webhook são geradas a partir dele)
- `AUTH_SECRET` e `APP_ENCRYPTION_KEY` diferentes dos de desenvolvimento
- `npm run db:migrate` em vez de `db:push`
- Worker rodando sob um supervisor (systemd, PM2, container próprio)
- Proxy sem buffer em `/api/realtime`, senão o SSE trava
- `MEDIA_STORAGE_DIR` apontando para um **volume persistente** — se o diretório sumir a cada
  deploy, os áudios e as fotos do histórico somem junto (as transcrições ficam, no banco)

Se você rodar o painel em várias instâncias, o diretório de mídia precisa ser compartilhado entre
elas (volume de rede) ou trocado por object storage. A troca é local: `src/lib/storage.ts` expõe
apenas `putMedia`/`getMedia`/`removeMedia`.

Para escalar horizontalmente, o painel pode ter várias instâncias — o worker também, já que o
BullMQ distribui os jobs. O Redis e o Postgres precisam ser compartilhados entre elas.

---

## O que ainda não existe

- Checkout e cobrança (só a estrutura de planos)
- **Envio** de arquivo pelo atendente — o recebimento é completo, o envio de mídia pela equipe
  ainda não tem tela de upload (a camada `sendMessage` já aceita `{ kind: "media" }`)
- DOCX e XLSX na leitura de documentos (PDF e texto puro funcionam)
- PDF digitalizado — sem camada de texto não há o que extrair; o caminho seria renderizar a
  página e passar pela visão
- Importação de arquivos no treinamento (o tipo `FILE` está no schema, o parser não)
- Relatórios e dashboard de métricas

### Nota sobre o extrator de PDF

`src/ai/understand.ts` traz um extrator próprio, que descomprime os streams e junta os operadores
de texto. Cobre o caso comum — comprovante, orçamento, contrato gerado por sistema — sem
arrastar uma dependência nativa. PDF com fonte em codificação exótica não sai dele, e por isso o
resultado vazio é tratado como *"não consegui ler"* em vez de *"documento em branco"*. Se isso
virar um problema recorrente, trocar por `pdf-parse` ou `pdfjs-dist` é uma mudança local.
