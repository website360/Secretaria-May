import { currentActor } from "@/lib/guards";
import { subscribeCompany } from "@/lib/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/// Stream SSE que empurra os eventos do inbox para o navegador da equipe.
/// Cada conexao assina apenas o canal Redis da propria empresa — e o que
/// garante que um tenant nao enxergue o movimento de outro.
export async function GET(request: Request) {
  const actor = await currentActor();
  if (!actor?.companyId) {
    return new Response("unauthorized", { status: 401 });
  }
  const companyId = actor.companyId;

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: string) => {
        try {
          controller.enqueue(encoder.encode(payload));
        } catch {
          /* cliente desconectou */
        }
      };

      send(`retry: 5000\n\n`);
      send(`event: ready\ndata: {}\n\n`);

      unsubscribe = subscribeCompany(companyId, (event) => {
        send(`data: ${JSON.stringify(event)}\n\n`);
      });

      // Proxies costumam derrubar SSE ocioso; o comentario mantem a conexao viva.
      heartbeat = setInterval(() => send(`: ping\n\n`), 25_000);

      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* ja fechado */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  function cleanup() {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
    unsubscribe?.();
    unsubscribe = null;
  }

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
