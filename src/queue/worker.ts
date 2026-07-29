/// Processo separado do Next.js. Roda com `npm run worker`.
/// Responsavel por: gerar as respostas da secretaria IA, sincronizar o status
/// dos canais e indexar a base de conhecimento.
import "dotenv/config";

import { Worker, type Job } from "bullmq";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { publishEvent } from "@/lib/events";
import { hasMessageQuota } from "@/lib/plan";
import { generateReply } from "@/ai/respond";
import { MissingOpenAiKeyError } from "@/ai/openai";
import { reindexKnowledgeItem } from "@/ai/knowledge";
import { decryptCredentials, getProvider, sendTypingIndicator } from "@/channels/registry";
import { sendMessage } from "@/services/outbound";
import { processMessageMedia } from "@/services/media";
import { transferToQueue } from "@/services/conversation";
import {
  QUEUE_AI_REPLY,
  QUEUE_CHANNEL_SYNC,
  QUEUE_KNOWLEDGE_INDEX,
  QUEUE_MEDIA,
  enqueueAiReply,
  type AiReplyJob,
  type ChannelSyncJob,
  type KnowledgeIndexJob,
  type MediaJob,
} from "./index";

const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 5);

// ---------------------------------------------------------------------------
// Resposta da secretaria IA
// ---------------------------------------------------------------------------

async function processAiReply(job: Job<AiReplyJob>) {
  const { conversationId } = job.data;

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      channel: true,
      contact: { select: { externalId: true } },
    },
  });
  if (!conversation) return;

  // Um humano assumiu entre o enfileiramento e a execucao: a IA cala a boca.
  if (conversation.status !== "BOT") return;
  if (!conversation.channel.aiEnabled) return;

  if (!(await hasMessageQuota(conversation.companyId))) {
    console.warn(`[worker] cota mensal estourada na empresa ${conversation.companyId}`);
    await transferToQueue(
      conversationId,
      "Cota mensal de mensagens do plano atingida",
      "A secretaria IA foi pausada por limite de plano. Um humano precisa assumir.",
    );
    return;
  }

  let outcome;
  try {
    outcome = await generateReply(conversationId);
  } catch (err) {
    if (err instanceof MissingOpenAiKeyError) {
      // Erro de configuracao da plataforma: nao adianta repetir o job.
      console.error("[worker] chave da OpenAI ausente");
      await transferToQueue(
        conversationId,
        "IA indisponivel (chave da OpenAI nao configurada)",
        "Configuracao pendente do administrador da plataforma.",
      );
      return;
    }
    throw err;
  }

  if (!outcome) return;

  if (outcome.contactUpdates) {
    await applyContactUpdates(conversationId, outcome.contactUpdates);
  }

  const agent = await prisma.aiAgent.findUniqueOrThrow({
    where: { companyId: conversation.companyId },
  });

  // Id da ultima mensagem do contato: a Cloud API da Meta so aceita o
  // indicador de digitacao amarrado a uma mensagem recebida.
  const lastInbound = await prisma.message.findFirst({
    where: { conversationId, direction: "INBOUND" },
    orderBy: { createdAt: "desc" },
    select: { externalId: true },
  });

  const replies = outcome.replies.filter((reply) => reply.trim().length > 0);

  for (const [index, reply] of replies.entries()) {
    // Digitacao simulada: o contato ve "digitando..." pelo tempo que uma
    // pessoa levaria para escrever aquele texto, e so entao recebe a
    // mensagem. E o que separa "robo que responde na hora" de atendimento.
    if (agent.simulateTyping) {
      await sendTypingIndicator(conversation.channel, conversation.contact.externalId, "on", {
        lastInboundExternalId: lastInbound?.externalId ?? undefined,
      });
      await sleep(typingDelayMs(reply, agent));
    } else if (index > 0) {
      // Sem simulacao, ainda espacamos o lote: mensagens disparadas no mesmo
      // instante chegam fora de ordem no aplicativo do contato.
      await sleep(700);
    }

    await sendMessage({
      conversationId,
      senderType: "AI",
      payload: { kind: "text", text: reply },
      // Contabilizamos os tokens uma vez so, na primeira mensagem do lote.
      aiTokensIn: index === 0 ? outcome.tokensIn : undefined,
      aiTokensOut: index === 0 ? outcome.tokensOut : undefined,
    });
  }

  if (agent.simulateTyping && replies.length > 0) {
    await sendTypingIndicator(conversation.channel, conversation.contact.externalId, "off");
  }

  if (outcome.handoff) {
    await transferToQueue(conversationId, outcome.handoff.reason, outcome.handoff.summary);
    return;
  }

  if (outcome.resolved) {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { status: "RESOLVED", closedAt: new Date(), aiSummary: outcome.resolved.summary },
    });
    await publishEvent(conversation.companyId, { type: "conversation.updated", conversationId });
  }
}

/// Quanto tempo uma pessoa levaria para digitar este texto.
///
/// Tem um piso: resposta de duas palavras enviada instantaneamente denuncia o
/// robo tanto quanto um texto gigante que aparece de uma vez.
function typingDelayMs(
  text: string,
  agent: { typingCharsPerSecond: number; maxTypingDelayMs: number },
): number {
  const charsPerSecond = Math.max(5, agent.typingCharsPerSecond);
  const estimated = (text.length / charsPerSecond) * 1000;
  return Math.min(Math.max(900, estimated), Math.max(1200, agent.maxTypingDelayMs));
}

async function applyContactUpdates(
  conversationId: string,
  updates: { name?: string; email?: string; note?: string },
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { contact: true },
  });
  if (!conversation) return;

  const patch: Record<string, unknown> = {};
  if (updates.name && !conversation.contact.name) patch.name = updates.name;
  if (updates.email && !conversation.contact.email) patch.email = updates.email;
  if (updates.note) {
    const existing = conversation.contact.notes ?? "";
    if (!existing.includes(updates.note)) {
      patch.notes = existing ? `${existing}\n- ${updates.note}` : `- ${updates.note}`;
    }
  }
  if (Object.keys(patch).length === 0) return;

  await prisma.contact.update({ where: { id: conversation.contactId }, data: patch });
}

// ---------------------------------------------------------------------------
// Interpretacao de midia recebida
// ---------------------------------------------------------------------------

/// Baixa e interpreta a midia, e so entao libera a resposta da IA.
///
/// A ordem importa: se a resposta fosse agendada junto com o recebimento, a
/// secretaria responderia antes da transcricao existir — e reagiria a um
/// "[audio recebido]" em vez de ao que o cliente falou.
async function processMedia(job: Job<MediaJob>) {
  const { messageId, companyId, ref, replyDebounceSeconds } = job.data;

  const outcome = await processMessageMedia(messageId, ref);
  if (outcome.status === "FAILED") {
    console.warn(`[worker] midia ${messageId} nao interpretada: ${outcome.error}`);
  }

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: {
      conversationId: true,
      conversation: {
        select: { status: true, channel: { select: { aiEnabled: true } } },
      },
    },
  });
  if (!message) return;

  const agent = await prisma.aiAgent.findUnique({
    where: { companyId },
    select: { isEnabled: true },
  });

  if (
    agent?.isEnabled &&
    message.conversation.channel.aiEnabled &&
    message.conversation.status === "BOT"
  ) {
    await enqueueAiReply(message.conversationId, companyId, replyDebounceSeconds);
  }
}

// ---------------------------------------------------------------------------
// Sincronizacao de canal
// ---------------------------------------------------------------------------

async function processChannelSync(job: Job<ChannelSyncJob>) {
  const channel = await prisma.channel.findUnique({ where: { id: job.data.channelId } });
  if (!channel || !channel.credentials) return;

  const provider = getProvider(channel.type);
  if (!provider.checkStatus) return;

  try {
    const result = await provider.checkStatus(channel, decryptCredentials(channel));
    await prisma.channel.update({
      where: { id: channel.id },
      data: {
        status:
          result.status === "CONNECTED"
            ? "CONNECTED"
            : result.status === "CONNECTING"
              ? "CONNECTING"
              : "ERROR",
        lastError: result.status === "ERROR" ? (result.message ?? "Falha desconhecida") : null,
        lastSyncAt: new Date(),
      },
    });
  } catch (err) {
    await prisma.channel.update({
      where: { id: channel.id },
      data: {
        status: "ERROR",
        lastError: err instanceof Error ? err.message : String(err),
        lastSyncAt: new Date(),
      },
    });
  }

  await publishEvent(channel.companyId, { type: "channel.updated", channelId: channel.id });
}

// ---------------------------------------------------------------------------

async function processKnowledgeIndex(job: Job<KnowledgeIndexJob>) {
  await reindexKnowledgeItem(job.data.itemId);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------

const connection = redis();

const workers = [
  new Worker<AiReplyJob>(QUEUE_AI_REPLY, processAiReply, { connection, concurrency: CONCURRENCY }),
  // Download + transcricao seguram o slot por mais tempo que uma resposta de
  // texto, entao a midia tem a propria fila e nao afoga o resto.
  new Worker<MediaJob>(QUEUE_MEDIA, processMedia, { connection, concurrency: CONCURRENCY }),
  new Worker<ChannelSyncJob>(QUEUE_CHANNEL_SYNC, processChannelSync, { connection, concurrency: 3 }),
  new Worker<KnowledgeIndexJob>(QUEUE_KNOWLEDGE_INDEX, processKnowledgeIndex, {
    connection,
    concurrency: 2,
  }),
];

for (const worker of workers) {
  worker.on("failed", (job, err) => {
    console.error(`[worker:${worker.name}] job ${job?.id} falhou:`, err?.message);
  });
  worker.on("error", (err) => {
    console.error(`[worker:${worker.name}] erro:`, err.message);
  });
}

console.log(`[worker] filas ativas: ${workers.map((w) => w.name).join(", ")}`);

async function shutdown(signal: string) {
  console.log(`[worker] recebido ${signal}, encerrando...`);
  await Promise.all(workers.map((w) => w.close()));
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
