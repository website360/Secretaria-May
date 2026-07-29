"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertCompanyActor } from "@/lib/guards";
import { sendMessage } from "@/services/outbound";
import {
  ConversationTakenError,
  assumeConversation,
  forwardConversation,
  markAsRead,
  reopenConversation,
  resolveConversation,
  returnToAi,
  transferToQueue,
} from "@/services/conversation";

export type ActionState = { error?: string; success?: string };

/// Garante que a conversa pertence a empresa de quem chamou. Toda action do
/// inbox comeca por aqui — e a fronteira do multi-tenant.
async function ownedConversation(conversationId: string, companyId: string) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, companyId },
    select: { id: true, status: true, assignedUserId: true },
  });
  if (!conversation) throw new Error("Conversa nao encontrada.");
  return conversation;
}

export async function sendAgentMessage(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z
    .object({
      conversationId: z.string().min(1),
      content: z.string().trim().min(1, "Escreva uma mensagem."),
      isInternal: z.coerce.boolean().optional(),
    })
    .safeParse({
      conversationId: formData.get("conversationId"),
      content: formData.get("content"),
      isInternal: formData.get("isInternal") === "on",
    });

  if (!parsed.success) return { error: parsed.error.issues[0].message };

  try {
    const actor = await assertCompanyActor("AGENT");
    const conversation = await ownedConversation(parsed.data.conversationId, actor.companyId);

    // Mandar mensagem e um jeito natural de assumir: se ninguem pegou ainda,
    // assumimos em nome de quem escreveu, para a IA parar de responder.
    if (!parsed.data.isInternal && conversation.status !== "ASSIGNED") {
      await assumeConversation(conversation.id, actor.companyId, actor.id, actor.name);
    }

    await sendMessage({
      conversationId: conversation.id,
      senderType: "AGENT",
      senderUserId: actor.id,
      payload: { kind: "text", text: parsed.data.content.trim() },
      isInternal: parsed.data.isInternal,
    });

    revalidatePath("/inbox");
    return { success: "Enviada." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao enviar." };
  }
}

export async function assumeAction(conversationId: string): Promise<ActionState> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await ownedConversation(conversationId, actor.companyId);
    await assumeConversation(conversationId, actor.companyId, actor.id, actor.name);
    revalidatePath("/inbox");
    return { success: "Voce assumiu este atendimento." };
  } catch (err) {
    if (err instanceof ConversationTakenError) return { error: err.message };
    return { error: err instanceof Error ? err.message : "Falha ao assumir." };
  }
}

export async function forwardAction(
  conversationId: string,
  targetUserId: string,
): Promise<ActionState> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await ownedConversation(conversationId, actor.companyId);
    await forwardConversation(conversationId, actor.companyId, targetUserId, actor.name);
    revalidatePath("/inbox");
    return { success: "Atendimento encaminhado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao encaminhar." };
  }
}

export async function returnToQueueAction(conversationId: string): Promise<ActionState> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await ownedConversation(conversationId, actor.companyId);
    await transferToQueue(conversationId, `Devolvido a fila por ${actor.name}`);
    revalidatePath("/inbox");
    return { success: "Devolvido a fila." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao devolver." };
  }
}

export async function returnToAiAction(conversationId: string): Promise<ActionState> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await ownedConversation(conversationId, actor.companyId);
    await returnToAi(conversationId, actor.companyId, actor.name);
    revalidatePath("/inbox");
    return { success: "A secretaria IA reassumiu." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao devolver para a IA." };
  }
}

export async function resolveAction(conversationId: string): Promise<ActionState> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await ownedConversation(conversationId, actor.companyId);
    await resolveConversation(conversationId, actor.companyId, actor.name);
    revalidatePath("/inbox");
    return { success: "Atendimento encerrado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao encerrar." };
  }
}

export async function reopenAction(conversationId: string): Promise<ActionState> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await ownedConversation(conversationId, actor.companyId);
    await reopenConversation(conversationId, actor.companyId, actor.name);
    revalidatePath("/inbox");
    return { success: "Atendimento reaberto." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao reabrir." };
  }
}

export async function markReadAction(conversationId: string): Promise<void> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await markAsRead(conversationId, actor.companyId);
  } catch {
    /* leitura e best-effort */
  }
}

export async function toggleTagAction(
  conversationId: string,
  tagId: string,
): Promise<ActionState> {
  try {
    const actor = await assertCompanyActor("AGENT");
    await ownedConversation(conversationId, actor.companyId);

    const tag = await prisma.tag.findFirst({
      where: { id: tagId, companyId: actor.companyId },
      select: { id: true },
    });
    if (!tag) return { error: "Etiqueta nao encontrada." };

    const existing = await prisma.conversationTag.findUnique({
      where: { conversationId_tagId: { conversationId, tagId } },
    });

    if (existing) {
      await prisma.conversationTag.delete({
        where: { conversationId_tagId: { conversationId, tagId } },
      });
    } else {
      await prisma.conversationTag.create({ data: { conversationId, tagId } });
    }

    revalidatePath("/inbox");
    return { success: "Etiquetas atualizadas." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao atualizar etiquetas." };
  }
}
