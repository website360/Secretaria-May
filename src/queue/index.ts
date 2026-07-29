import { Queue } from "bullmq";
import { redis } from "@/lib/redis";

import type { MediaRef } from "@/channels/types";

export const QUEUE_AI_REPLY = "ai-reply";
export const QUEUE_CHANNEL_SYNC = "channel-sync";
export const QUEUE_KNOWLEDGE_INDEX = "knowledge-index";
export const QUEUE_MEDIA = "media-process";

export type AiReplyJob = { conversationId: string; companyId: string };
export type ChannelSyncJob = { channelId: string };
export type KnowledgeIndexJob = { itemId: string };
export type MediaJob = {
  messageId: string;
  companyId: string;
  ref: MediaRef;
  /// Debounce da conversa, repassado para agendar a resposta da IA depois que
  /// a midia for interpretada.
  replyDebounceSeconds: number;
};

const globalForQueues = globalThis as unknown as {
  queues?: Record<string, Queue>;
};

function queue<T>(name: string): Queue<T> {
  if (!globalForQueues.queues) globalForQueues.queues = {};
  if (!globalForQueues.queues[name]) {
    globalForQueues.queues[name] = new Queue(name, {
      connection: redis(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 3000 },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 1000 },
      },
    });
  }
  return globalForQueues.queues[name] as Queue<T>;
}

export const aiReplyQueue = () => queue<AiReplyJob>(QUEUE_AI_REPLY);
export const channelSyncQueue = () => queue<ChannelSyncJob>(QUEUE_CHANNEL_SYNC);
export const knowledgeIndexQueue = () => queue<KnowledgeIndexJob>(QUEUE_KNOWLEDGE_INDEX);
export const mediaQueue = () => queue<MediaJob>(QUEUE_MEDIA);

/// Agenda a resposta da IA com debounce por conversa.
///
/// O contato costuma mandar 3-4 mensagens picotadas em sequencia. Usamos o
/// `jobId` fixo por conversa + `delay`: enquanto o job pendente nao roda,
/// removemos e reagendamos, de modo que a IA responda uma vez so, ja com todas
/// as mensagens no historico.
export async function enqueueAiReply(conversationId: string, companyId: string, delaySeconds?: number) {
  const q = aiReplyQueue();
  // O BullMQ recusa ":" em jobId customizado — ele usa esse caractere como
  // separador das proprias chaves no Redis. Usar ":" faz o `add` lancar e o
  // job nunca entrar na fila.
  const jobId = `ai-${conversationId}`;
  const delay = Math.max(0, (delaySeconds ?? 6) * 1000);

  try {
    const existing = await q.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      // Job ja em execucao nao pode ser removido; a mensagem nova entra no
      // proximo ciclo, disparado ao fim do atual.
      if (state === "delayed" || state === "waiting") {
        await existing.remove();
      } else {
        return;
      }
    }
  } catch {
    /* corrida com o worker: seguimos e tentamos adicionar */
  }

  await q.add("reply", { conversationId, companyId }, { jobId, delay });
}

/// Agenda o download e a interpretacao de uma midia recebida.
/// Roda antes da resposta da IA: sem a transcricao, a secretaria responderia
/// a um "[audio recebido]" — que e exatamente o que queremos evitar.
export async function enqueueMediaProcessing(job: MediaJob) {
  await mediaQueue().add("process", job, {
    jobId: `media-${job.messageId}`,
    // Download e transcricao dependem de rede alheia; vale mais tentativa e
    // um intervalo maior do que a fila padrao.
    attempts: 4,
    backoff: { type: "exponential", delay: 5000 },
  });
}

export async function enqueueChannelSync(channelId: string) {
  await channelSyncQueue().add("sync", { channelId }, { jobId: `sync-${channelId}` });
}

export async function enqueueKnowledgeIndex(itemId: string) {
  await knowledgeIndexQueue().add("index", { itemId }, { jobId: `idx-${itemId}` });
}
