import { prisma } from "@/lib/prisma";
import { currentActor } from "@/lib/guards";
import { getMedia } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/// Serve um arquivo recebido no atendimento.
///
/// O arquivo so sai daqui para quem esta logado na empresa dona da mensagem —
/// e o mesmo limite de tenant que vale para o resto do sistema. Nao existe
/// URL publica: o `messageId` sozinho nao da acesso a nada.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ messageId: string }> },
) {
  const actor = await currentActor();
  if (!actor?.companyId) return new Response("unauthorized", { status: 401 });

  const { messageId } = await params;

  const message = await prisma.message.findFirst({
    where: { id: messageId, companyId: actor.companyId },
    select: {
      mediaStorageKey: true,
      mediaMimeType: true,
      mediaFileName: true,
      mediaSizeBytes: true,
    },
  });

  if (!message?.mediaStorageKey) return new Response("not found", { status: 404 });

  let data: Buffer;
  try {
    data = await getMedia(message.mediaStorageKey);
  } catch {
    // Volume remontado, arquivo limpo por retencao: o registro fica, o
    // arquivo nao. 404 e mais honesto do que 500.
    return new Response("arquivo indisponivel", { status: 404 });
  }

  const download = new URL(request.url).searchParams.get("download") === "1";
  const fileName = sanitizeFileName(message.mediaFileName ?? `arquivo-${messageId}`);

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": message.mediaMimeType ?? "application/octet-stream",
      "Content-Length": String(data.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      // Conteudo imutavel por mensagem, mas privado: nunca em cache de proxy.
      "Cache-Control": "private, max-age=86400, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/// Nome de arquivo vem do contato; nao pode virar cabecalho com aspas ou
/// quebra de linha injetada.
function sanitizeFileName(value: string): string {
  return value.replace(/[^\w.\- ]/g, "_").slice(0, 120) || "arquivo";
}
