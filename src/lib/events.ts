import { redis, redisSubscriber } from "./redis";

/// Eventos empurrados para o inbox aberto nos navegadores da equipe.
export type RealtimeEvent =
  | { type: "message.created"; conversationId: string; messageId: string }
  | { type: "conversation.updated"; conversationId: string }
  | { type: "conversation.created"; conversationId: string }
  | { type: "channel.updated"; channelId: string };

function channelName(companyId: string) {
  return `rt:company:${companyId}`;
}

export async function publishEvent(companyId: string, event: RealtimeEvent) {
  try {
    await redis().publish(channelName(companyId), JSON.stringify(event));
  } catch (err) {
    // Realtime e melhoria de experiencia, nao pode derrubar o fluxo de
    // mensagem. A UI tem polling de fallback.
    console.error("[events] falha ao publicar", err);
  }
}

/// Assina os eventos de uma empresa. Devolve a funcao de cancelamento.
export function subscribeCompany(
  companyId: string,
  onEvent: (event: RealtimeEvent) => void,
): () => void {
  const name = channelName(companyId);
  const sub = redisSubscriber().duplicate();

  void sub.subscribe(name).catch((err) => {
    console.error("[events] falha ao assinar", err);
  });

  const handler = (ch: string, payload: string) => {
    if (ch !== name) return;
    try {
      onEvent(JSON.parse(payload) as RealtimeEvent);
    } catch {
      /* payload invalido: ignora */
    }
  };
  sub.on("message", handler);

  return () => {
    sub.off("message", handler);
    void sub.quit().catch(() => undefined);
  };
}
