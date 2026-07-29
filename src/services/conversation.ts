import { prisma } from "@/lib/prisma";
import { publishEvent } from "@/lib/events";
import { truncate } from "@/lib/utils";

/// Escreve um evento na thread ("Fulano assumiu"), visivel so para a equipe.
async function systemNote(conversationId: string, content: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { companyId: true, channelId: true },
  });
  if (!conversation) return;

  await prisma.message.create({
    data: {
      companyId: conversation.companyId,
      conversationId,
      channelId: conversation.channelId,
      direction: "OUTBOUND",
      senderType: "SYSTEM",
      type: "TEXT",
      content,
      status: "SENT",
      isInternal: true,
    },
  });
}

/// Passa a conversa para a fila humana. Chamado pela IA (tool de handoff) e
/// tambem por um atendente que devolve o atendimento para a fila.
export async function transferToQueue(
  conversationId: string,
  reason: string,
  summary?: string,
) {
  const conversation = await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      status: "QUEUED",
      assignedUserId: null,
      assignedAt: null,
      handoffReason: truncate(reason, 200),
      ...(summary ? { aiSummary: summary } : {}),
    },
    select: { id: true, companyId: true },
  });

  await systemNote(conversationId, `⇄ Transferido para a fila humana. Motivo: ${reason}`);
  await publishEvent(conversation.companyId, { type: "conversation.updated", conversationId });
  return conversation;
}

export class ConversationTakenError extends Error {
  constructor(readonly byName: string) {
    super(`Este atendimento ja foi assumido por ${byName}.`);
    this.name = "ConversationTakenError";
  }
}

/// Assumir o atendimento. A condicao no `updateMany` e o que impede dois
/// atendentes de pegarem a mesma conversa em uma corrida: quem chegar depois
/// atualiza 0 linhas e recebe o erro.
export async function assumeConversation(
  conversationId: string,
  companyId: string,
  userId: string,
  userName: string,
) {
  const result = await prisma.conversation.updateMany({
    where: {
      id: conversationId,
      companyId,
      OR: [{ assignedUserId: null }, { assignedUserId: userId }],
    },
    data: {
      status: "ASSIGNED",
      assignedUserId: userId,
      assignedAt: new Date(),
      unreadCount: 0,
    },
  });

  if (result.count === 0) {
    const current = await prisma.conversation.findFirst({
      where: { id: conversationId, companyId },
      include: { assignedUser: { select: { name: true } } },
    });
    throw new ConversationTakenError(current?.assignedUser?.name ?? "outro atendente");
  }

  await systemNote(conversationId, `👤 ${userName} assumiu o atendimento.`);
  await publishEvent(companyId, { type: "conversation.updated", conversationId });
}

/// Encaminha para outro atendente da mesma empresa.
export async function forwardConversation(
  conversationId: string,
  companyId: string,
  targetUserId: string,
  actorName: string,
) {
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, companyId, isActive: true },
    select: { id: true, name: true },
  });
  if (!target) throw new Error("Atendente de destino nao encontrado nesta empresa.");

  const result = await prisma.conversation.updateMany({
    where: { id: conversationId, companyId },
    data: {
      status: "ASSIGNED",
      assignedUserId: target.id,
      assignedAt: new Date(),
    },
  });
  if (result.count === 0) throw new Error("Conversa nao encontrada.");

  await systemNote(conversationId, `➡️ ${actorName} encaminhou o atendimento para ${target.name}.`);
  await publishEvent(companyId, { type: "conversation.updated", conversationId });
}

/// Devolve o atendimento para a secretaria IA.
export async function returnToAi(conversationId: string, companyId: string, actorName: string) {
  const result = await prisma.conversation.updateMany({
    where: { id: conversationId, companyId },
    data: { status: "BOT", assignedUserId: null, assignedAt: null, handoffReason: null },
  });
  if (result.count === 0) throw new Error("Conversa nao encontrada.");

  await systemNote(conversationId, `🤖 ${actorName} devolveu o atendimento para a secretaria IA.`);
  await publishEvent(companyId, { type: "conversation.updated", conversationId });
}

export async function resolveConversation(
  conversationId: string,
  companyId: string,
  actorName: string,
  summary?: string,
) {
  const result = await prisma.conversation.updateMany({
    where: { id: conversationId, companyId },
    data: {
      status: "RESOLVED",
      closedAt: new Date(),
      unreadCount: 0,
      ...(summary ? { aiSummary: summary } : {}),
    },
  });
  if (result.count === 0) throw new Error("Conversa nao encontrada.");

  await systemNote(conversationId, `✅ Atendimento encerrado por ${actorName}.`);
  await publishEvent(companyId, { type: "conversation.updated", conversationId });
}

export async function reopenConversation(
  conversationId: string,
  companyId: string,
  actorName: string,
) {
  const result = await prisma.conversation.updateMany({
    where: { id: conversationId, companyId },
    data: { status: "QUEUED", closedAt: null },
  });
  if (result.count === 0) throw new Error("Conversa nao encontrada.");

  await systemNote(conversationId, `↩️ ${actorName} reabriu o atendimento.`);
  await publishEvent(companyId, { type: "conversation.updated", conversationId });
}

export async function markAsRead(conversationId: string, companyId: string) {
  await prisma.conversation.updateMany({
    where: { id: conversationId, companyId },
    data: { unreadCount: 0 },
  });
  await publishEvent(companyId, { type: "conversation.updated", conversationId });
}
