import { prisma } from "@/lib/prisma";
import { publishEvent } from "@/lib/events";
import { bumpUsage } from "@/lib/plan";
import { putMedia } from "@/lib/storage";
import { classifyMedia } from "@/channels/media";
import { fetchChannelMedia } from "@/channels/registry";
import type { MediaRef } from "@/channels/types";
import { describeImage, extractDocumentText, transcribeAudio } from "@/ai/understand";
import { MissingOpenAiKeyError } from "@/ai/openai";

export type MediaOutcome = {
  status: "READY" | "FAILED" | "SKIPPED";
  transcript?: string;
  error?: string;
};

/// Baixa, guarda e interpreta a midia de uma mensagem recebida.
///
/// Duas coisas separadas acontecem aqui, e elas falham de forma independente:
/// guardar o arquivo (para o atendente humano ver) e interpreta-lo (para a IA
/// entender). Se a interpretacao falhar, o arquivo continua disponivel no
/// inbox e a conversa segue — com a IA sabendo que nao conseguiu ler.
export async function processMessageMedia(
  messageId: string,
  ref: MediaRef,
): Promise<MediaOutcome> {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { channel: true },
  });
  if (!message) return { status: "FAILED", error: "Mensagem nao encontrada." };

  const agent = await prisma.aiAgent.findUnique({
    where: { companyId: message.companyId },
  });

  // 1. Baixar e guardar. Sem isso nao ha o que interpretar nem o que mostrar.
  let file;
  try {
    file = await fetchChannelMedia(message.channel, ref);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return finish(messageId, message.companyId, {
      status: "FAILED",
      error: `Nao foi possivel baixar o arquivo: ${reason}`,
    });
  }

  const mimeType = message.mediaMimeType || file.mimeType;
  const stored = await putMedia(
    message.companyId,
    file.data,
    mimeType,
    file.fileName ?? message.mediaFileName ?? undefined,
  );

  await prisma.message.update({
    where: { id: messageId },
    data: {
      mediaStorageKey: stored.key,
      mediaMimeType: mimeType,
      mediaSizeBytes: stored.sizeBytes,
      mediaFileName: file.fileName ?? message.mediaFileName,
      mediaDurationSeconds: file.durationSeconds ?? message.mediaDurationSeconds,
    },
  });

  // 2. Interpretar, conforme o que a empresa habilitou.
  const kind = classifyMedia(mimeType);

  if (!agent) {
    return finish(messageId, message.companyId, { status: "SKIPPED" });
  }

  const enabled =
    (kind === "audio" && agent.transcribeAudio) ||
    (kind === "video" && agent.transcribeAudio) ||
    (kind === "image" && agent.analyzeImages) ||
    (kind === "document" && agent.readDocuments);

  if (!enabled) {
    return finish(messageId, message.companyId, { status: "SKIPPED" });
  }

  try {
    let transcript: string;

    switch (kind) {
      case "audio":
      case "video": {
        // A API de transcricao aceita containers de video e extrai o audio.
        transcript = (await transcribeAudio(file.data, mimeType, agent)).transcript;
        // Transcricao e cobrada por minuto: sem este contador o custo real
        // da empresa fica invisivel no painel.
        await bumpUsage(message.companyId, {
          audioSeconds: file.durationSeconds ?? message.mediaDurationSeconds ?? 0,
        });
        break;
      }

      case "image": {
        // A legenda da imagem entra como contexto: "ta certo esse valor?"
        // muda completamente o que interessa na foto.
        const caption = isPlaceholder(message.content) ? undefined : message.content;
        const result = await describeImage(
          file.data,
          mimeType,
          agent,
          agent.businessInfo,
          caption,
        );
        transcript = result.transcript;
        await bumpUsage(message.companyId, {
          imagesAnalyzed: 1,
          aiTokensIn: result.tokensIn,
          aiTokensOut: result.tokensOut,
        });
        break;
      }

      case "document":
        transcript = (
          await extractDocumentText(file.data, mimeType, file.fileName ?? undefined)
        ).transcript;
        // Extracao de texto roda local, sem custo de API. Contamos so o volume.
        await bumpUsage(message.companyId, { documentsRead: 1 });
        break;

      default:
        return finish(messageId, message.companyId, { status: "SKIPPED" });
    }

    return finish(messageId, message.companyId, { status: "READY", transcript });
  } catch (err) {
    if (err instanceof MissingOpenAiKeyError) {
      return finish(messageId, message.companyId, {
        status: "FAILED",
        error: "IA indisponivel: chave da OpenAI nao configurada na plataforma.",
      });
    }
    const reason = err instanceof Error ? err.message : String(err);
    return finish(messageId, message.companyId, { status: "FAILED", error: reason });
  }
}

async function finish(
  messageId: string,
  companyId: string,
  outcome: MediaOutcome,
): Promise<MediaOutcome> {
  const message = await prisma.message.update({
    where: { id: messageId },
    data: {
      mediaStatus: outcome.status,
      transcript: outcome.transcript ?? null,
      mediaError: outcome.error ?? null,
    },
    select: { conversationId: true },
  });

  await publishEvent(companyId, {
    type: "message.created",
    conversationId: message.conversationId,
    messageId,
  });

  return outcome;
}

/// Rotulos que nos mesmos colocamos quando a midia nao tem legenda.
/// Nao servem como contexto e nao devem ir para o modelo de visao.
function isPlaceholder(content: string): boolean {
  return /^\[(imagem|audio|mensagem de voz|video|documento|figurinha|arquivo)/i.test(content.trim());
}

/// Texto que a IA le no lugar de um "[audio recebido]" cru.
///
/// A distincao importa: uma transcricao entra como fala do cliente, enquanto
/// uma descricao de imagem entra como observacao sobre o que ele enviou.
export function renderMediaForAi(message: {
  type: string;
  content: string;
  transcript: string | null;
  mediaStatus: string;
  mediaError: string | null;
  mediaFileName: string | null;
  mediaDurationSeconds: number | null;
}): string {
  if (message.mediaStatus === "NONE") return message.content;

  const caption = isPlaceholder(message.content) ? null : message.content.trim();

  if (message.mediaStatus === "READY" && message.transcript) {
    switch (message.type) {
      case "AUDIO":
        return `[o cliente enviou um audio${duration(message.mediaDurationSeconds)}, transcrito abaixo]\n${message.transcript}`;
      case "VIDEO":
        return `[o cliente enviou um video; audio transcrito abaixo]\n${message.transcript}${
          caption ? `\n[legenda do video] ${caption}` : ""
        }`;
      case "IMAGE":
      case "STICKER":
        return `[o cliente enviou uma imagem; descricao e texto lido abaixo]\n${message.transcript}${
          caption ? `\n[legenda da imagem] ${caption}` : ""
        }`;
      case "DOCUMENT":
        return `[o cliente enviou o documento "${message.mediaFileName ?? "arquivo"}"; conteudo abaixo]\n${message.transcript}${
          caption ? `\n[legenda] ${caption}` : ""
        }`;
      default:
        return message.transcript;
    }
  }

  // Falhou ou foi pulado: a IA precisa saber que existe algo que ela nao viu,
  // para pedir o conteudo por texto ou transferir — nunca para ignorar.
  const label = mediaLabel(message.type);
  const reason =
    message.mediaStatus === "FAILED"
      ? `nao consegui interpretar (${message.mediaError ?? "erro desconhecido"})`
      : "a leitura automatica deste tipo de arquivo esta desligada";

  return `[o cliente enviou ${label} e ${reason}]${caption ? `\n[legenda] ${caption}` : ""}`;
}

function mediaLabel(type: string): string {
  switch (type) {
    case "AUDIO":
      return "um audio";
    case "IMAGE":
      return "uma imagem";
    case "VIDEO":
      return "um video";
    case "DOCUMENT":
      return "um documento";
    case "STICKER":
      return "uma figurinha";
    default:
      return "um arquivo";
  }
}

function duration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds < 60) return ` de ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return ` de ${minutes}min${rest ? ` ${rest}s` : ""}`;
}
