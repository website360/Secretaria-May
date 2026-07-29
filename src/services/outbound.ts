import type { MessageType, SenderType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { publishEvent } from "@/lib/events";
import { bumpUsage } from "@/lib/plan";
import { truncate } from "@/lib/utils";
import { decryptCredentials, getProvider } from "@/channels/registry";
import type { OutboundPayload } from "@/channels/types";

export type SendOptions = {
  conversationId: string;
  senderType: SenderType;
  senderUserId?: string;
  payload: OutboundPayload;
  /// Nota interna: grava na thread mas nao envia ao contato.
  isInternal?: boolean;
  aiTokensIn?: number;
  aiTokensOut?: number;
};

/// Grava a mensagem e a entrega pelo provedor do canal.
///
/// A mensagem e persistida ANTES do envio: se o provedor falhar, o registro
/// fica com status FAILED e o atendente ve o que aconteceu, em vez de a
/// mensagem sumir.
export async function sendMessage(options: SendOptions) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: options.conversationId },
    include: { channel: true, contact: true },
  });
  if (!conversation) throw new Error("Conversa nao encontrada.");

  const content =
    options.payload.kind === "text"
      ? options.payload.text
      : options.payload.caption || `[${describeMedia(options.payload.mimeType)}]`;

  const message = await prisma.message.create({
    data: {
      companyId: conversation.companyId,
      conversationId: conversation.id,
      channelId: conversation.channelId,
      direction: "OUTBOUND",
      senderType: options.senderType,
      senderUserId: options.senderUserId,
      type: options.payload.kind === "text" ? "TEXT" : mediaMessageType(options.payload.mimeType),
      content,
      mediaUrl: options.payload.kind === "media" ? options.payload.url : undefined,
      mediaMimeType: options.payload.kind === "media" ? options.payload.mimeType : undefined,
      status: options.isInternal ? "SENT" : "PENDING",
      isInternal: options.isInternal ?? false,
      aiTokensIn: options.aiTokensIn,
      aiTokensOut: options.aiTokensOut,
    },
  });

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: message.createdAt,
      lastMessagePreview: truncate(options.isInternal ? `📝 ${content}` : content, 120),
    },
  });

  await publishEvent(conversation.companyId, {
    type: "message.created",
    conversationId: conversation.id,
    messageId: message.id,
  });

  if (options.isInternal) return message;

  try {
    const credentials = decryptCredentials(conversation.channel);
    const provider = getProvider(conversation.channel.type);
    const result = await provider.send(
      conversation.channel,
      credentials,
      conversation.contact.externalId,
      options.payload,
    );

    const updated = await prisma.message.update({
      where: { id: message.id },
      data: { status: "SENT", externalId: result.externalId },
    });

    await bumpUsage(conversation.companyId, {
      messagesOut: 1,
      ...(options.senderType === "AI" ? { aiReplies: 1 } : {}),
      aiTokensIn: options.aiTokensIn ?? 0,
      aiTokensOut: options.aiTokensOut ?? 0,
    });

    return updated;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    await prisma.message.update({
      where: { id: message.id },
      data: { status: "FAILED", failureReason: reason },
    });
    await prisma.channel.update({
      where: { id: conversation.channelId },
      data: { lastError: reason },
    });
    await publishEvent(conversation.companyId, {
      type: "message.created",
      conversationId: conversation.id,
      messageId: message.id,
    });
    throw err;
  }
}

function mediaMessageType(mime?: string): MessageType {
  if (!mime) return "DOCUMENT";
  if (mime.startsWith("image/")) return "IMAGE";
  if (mime.startsWith("audio/")) return "AUDIO";
  if (mime.startsWith("video/")) return "VIDEO";
  return "DOCUMENT";
}

function describeMedia(mime?: string): string {
  switch (mediaMessageType(mime)) {
    case "IMAGE":
      return "imagem";
    case "AUDIO":
      return "audio";
    case "VIDEO":
      return "video";
    default:
      return "documento";
  }
}
