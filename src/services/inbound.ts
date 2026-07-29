import type { Channel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { publishEvent } from "@/lib/events";
import { bumpUsage } from "@/lib/plan";
import { truncate } from "@/lib/utils";
import type { InboundMessage, StatusUpdate } from "@/channels/types";
import { enqueueAiReply, enqueueMediaProcessing } from "@/queue";

/// Persiste uma mensagem recebida e agenda a resposta da IA quando cabivel.
/// Idempotente por `externalId`: provedores reentregam webhook e nao podemos
/// duplicar mensagem nem disparar a IA duas vezes.
export async function handleInboundMessage(channel: Channel, inbound: InboundMessage) {
  if (inbound.externalId) {
    const existing = await prisma.message.findUnique({
      where: { channelId_externalId: { channelId: channel.id, externalId: inbound.externalId } },
      select: { id: true },
    });
    if (existing) return;
  }

  const contact = await upsertContact(channel, inbound);
  if (contact.isBlocked) return;

  const { conversation, isNew } = await findOrCreateConversation(channel, contact.id);

  const message = await prisma.message.create({
    data: {
      companyId: channel.companyId,
      conversationId: conversation.id,
      channelId: channel.id,
      direction: "INBOUND",
      senderType: "CONTACT",
      type: inbound.type,
      content: inbound.content,
      mediaUrl: inbound.mediaUrl,
      mediaMimeType: inbound.mediaMimeType,
      mediaFileName: inbound.mediaFileName,
      mediaDurationSeconds: inbound.mediaDurationSeconds,
      mediaStatus: inbound.mediaRef ? "PENDING" : "NONE",
      externalId: inbound.externalId,
      status: "DELIVERED",
      createdAt: inbound.timestamp ?? new Date(),
    },
  });

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: message.createdAt,
      lastMessagePreview: truncate(inbound.content, 120),
      unreadCount: { increment: 1 },
      // Conversa resolvida que recebe mensagem nova volta a ativa. Se a IA
      // esta ligada no canal, ela reassume; senao volta para a fila humana.
      ...(conversation.status === "RESOLVED"
        ? { status: channel.aiEnabled ? "BOT" : "QUEUED", closedAt: null }
        : {}),
    },
  });

  await bumpUsage(channel.companyId, { messagesIn: 1 });

  await publishEvent(channel.companyId, {
    type: isNew ? "conversation.created" : "conversation.updated",
    conversationId: conversation.id,
  });
  await publishEvent(channel.companyId, {
    type: "message.created",
    conversationId: conversation.id,
    messageId: message.id,
  });

  // Conversa em posse de um humano nunca recebe resposta automatica.
  const statusAfter =
    conversation.status === "RESOLVED" ? (channel.aiEnabled ? "BOT" : "QUEUED") : conversation.status;

  const agent = await prisma.aiAgent.findUnique({
    where: { companyId: channel.companyId },
    select: { isEnabled: true, debounceSeconds: true },
  });
  const debounce = agent?.debounceSeconds ?? 6;

  // Midia entra na fila de interpretacao antes de qualquer resposta. O
  // download acontece mesmo com a IA desligada: o atendente humano tambem
  // precisa ver a foto e ouvir o audio no inbox.
  if (inbound.mediaRef) {
    await enqueueMediaProcessing({
      messageId: message.id,
      companyId: channel.companyId,
      ref: inbound.mediaRef,
      replyDebounceSeconds: debounce,
    });
    return;
  }

  if (channel.aiEnabled && statusAfter === "BOT" && agent?.isEnabled) {
    await enqueueAiReply(conversation.id, channel.companyId, debounce);
  }
}

async function upsertContact(channel: Channel, inbound: InboundMessage) {
  const existing = await prisma.contact.findUnique({
    where: {
      companyId_externalId: {
        companyId: channel.companyId,
        externalId: inbound.contactExternalId,
      },
    },
  });

  if (existing) {
    // So sobrescrevemos o que o provedor trouxe, e nunca um nome que a equipe
    // ja editou a mao (nome editado fica diferente do pushName do provedor).
    const patch: Record<string, unknown> = {};
    if (!existing.name && inbound.contactName) patch.name = inbound.contactName;
    if (!existing.phone && inbound.contactPhone) patch.phone = inbound.contactPhone;
    if (inbound.contactAvatarUrl && existing.avatarUrl !== inbound.contactAvatarUrl) {
      patch.avatarUrl = inbound.contactAvatarUrl;
    }
    if (Object.keys(patch).length === 0) return existing;
    return prisma.contact.update({ where: { id: existing.id }, data: patch });
  }

  return prisma.contact.create({
    data: {
      companyId: channel.companyId,
      externalId: inbound.contactExternalId,
      name: inbound.contactName,
      phone: inbound.contactPhone,
      avatarUrl: inbound.contactAvatarUrl,
    },
  });
}

async function findOrCreateConversation(channel: Channel, contactId: string) {
  const open = await prisma.conversation.findFirst({
    where: { channelId: channel.id, contactId },
    orderBy: { lastMessageAt: "desc" },
  });

  // Reaproveitamos a conversa existente sempre: o historico de um contato no
  // mesmo canal e uma thread continua, como no proprio WhatsApp.
  if (open) return { conversation: open, isNew: false };

  const conversation = await prisma.conversation.create({
    data: {
      companyId: channel.companyId,
      channelId: channel.id,
      contactId,
      status: channel.aiEnabled ? "BOT" : "QUEUED",
    },
  });
  return { conversation, isNew: true };
}

/// Aplica atualizacoes de status (enviado/entregue/lido) vindas do provedor.
export async function handleStatusUpdates(channel: Channel, updates: StatusUpdate[]) {
  for (const update of updates) {
    const message = await prisma.message.findUnique({
      where: { channelId_externalId: { channelId: channel.id, externalId: update.externalId } },
      select: { id: true, conversationId: true, status: true },
    });
    if (!message) continue;
    // Nao regredimos status: um DELIVERED atrasado nao pode apagar um READ.
    if (rank(update.status) <= rank(message.status)) continue;

    await prisma.message.update({
      where: { id: message.id },
      data: { status: update.status, failureReason: update.failureReason },
    });
    await publishEvent(channel.companyId, {
      type: "message.created",
      conversationId: message.conversationId,
      messageId: message.id,
    });
  }
}

function rank(status: string): number {
  switch (status) {
    case "PENDING":
      return 0;
    case "SENT":
      return 1;
    case "DELIVERED":
      return 2;
    case "READ":
      return 3;
    case "FAILED":
      return 4; // falha sempre vence
    default:
      return -1;
  }
}
