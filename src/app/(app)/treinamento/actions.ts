"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertCompanyActor } from "@/lib/guards";
import { assertCanAddKnowledgeItem } from "@/lib/plan";
import { enqueueKnowledgeIndex } from "@/queue";

export type KnowledgeState = { error?: string; success?: string };

const schema = z.object({
  type: z.enum(["TEXT", "FAQ"]),
  title: z.string().trim().min(2, "Informe um titulo."),
  question: z.string().trim().optional(),
  content: z.string().trim().min(5, "O conteudo precisa ter pelo menos 5 caracteres."),
});

export async function createKnowledgeItem(
  _prev: KnowledgeState,
  formData: FormData,
): Promise<KnowledgeState> {
  try {
    const actor = await assertCompanyActor("ADMIN");

    const parsed = schema.safeParse({
      type: formData.get("type"),
      title: formData.get("title"),
      question: formData.get("question") || undefined,
      content: formData.get("content"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    if (parsed.data.type === "FAQ" && !parsed.data.question) {
      return { error: "Em um item de FAQ, a pergunta e obrigatoria." };
    }

    await assertCanAddKnowledgeItem(actor.companyId);

    const item = await prisma.knowledgeItem.create({
      data: {
        companyId: actor.companyId,
        type: parsed.data.type,
        title: parsed.data.title,
        question: parsed.data.question,
        content: parsed.data.content,
        embedding: [],
      },
    });

    // A indexacao roda no worker: salvar nao pode ficar esperando a OpenAI.
    await enqueueKnowledgeIndex(item.id);

    revalidatePath("/treinamento");
    return { success: "Item adicionado. A indexacao acontece em segundos." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao salvar." };
  }
}

export async function updateKnowledgeItem(
  _prev: KnowledgeState,
  formData: FormData,
): Promise<KnowledgeState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const id = String(formData.get("id") ?? "");

    const parsed = schema.safeParse({
      type: formData.get("type"),
      title: formData.get("title"),
      question: formData.get("question") || undefined,
      content: formData.get("content"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const result = await prisma.knowledgeItem.updateMany({
      where: { id, companyId: actor.companyId },
      data: {
        type: parsed.data.type,
        title: parsed.data.title,
        question: parsed.data.question ?? null,
        content: parsed.data.content,
        // Zera o hash para forcar a reindexacao do conteudo novo.
        contentHash: null,
      },
    });
    if (result.count === 0) return { error: "Item nao encontrado." };

    await enqueueKnowledgeIndex(id);
    revalidatePath("/treinamento");
    return { success: "Item atualizado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao atualizar." };
  }
}

export async function toggleKnowledgeItem(id: string): Promise<KnowledgeState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const item = await prisma.knowledgeItem.findFirst({
      where: { id, companyId: actor.companyId },
      select: { isActive: true },
    });
    if (!item) return { error: "Item nao encontrado." };

    await prisma.knowledgeItem.updateMany({
      where: { id, companyId: actor.companyId },
      data: { isActive: !item.isActive },
    });

    revalidatePath("/treinamento");
    return { success: item.isActive ? "Item desativado." : "Item reativado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao alterar." };
  }
}

export async function deleteKnowledgeItem(id: string): Promise<KnowledgeState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const result = await prisma.knowledgeItem.deleteMany({
      where: { id, companyId: actor.companyId },
    });
    if (result.count === 0) return { error: "Item nao encontrado." };

    revalidatePath("/treinamento");
    return { success: "Item removido." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}

/// Importa varios pares pergunta/resposta de uma vez.
/// Formato por linha: `pergunta | resposta`.
export async function bulkImportFaq(
  _prev: KnowledgeState,
  formData: FormData,
): Promise<KnowledgeState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const raw = String(formData.get("bulk") ?? "").trim();
    if (!raw) return { error: "Cole ao menos uma linha." };

    const rows = raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const separator = line.indexOf("|");
        if (separator < 0) return null;
        const question = line.slice(0, separator).trim();
        const answer = line.slice(separator + 1).trim();
        if (!question || !answer) return null;
        return { question, answer };
      })
      .filter((row): row is { question: string; answer: string } => row !== null);

    if (rows.length === 0) {
      return { error: 'Nenhuma linha valida. Use o formato "pergunta | resposta".' };
    }

    const created: string[] = [];
    for (const row of rows) {
      try {
        await assertCanAddKnowledgeItem(actor.companyId);
      } catch (err) {
        // Limite do plano atingido no meio da importacao: para e conta o que deu.
        if (created.length === 0) throw err;
        break;
      }
      const item = await prisma.knowledgeItem.create({
        data: {
          companyId: actor.companyId,
          type: "FAQ",
          title: row.question.slice(0, 80),
          question: row.question,
          content: row.answer,
          embedding: [],
        },
      });
      created.push(item.id);
    }

    for (const id of created) await enqueueKnowledgeIndex(id);

    revalidatePath("/treinamento");
    const skipped = rows.length - created.length;
    return {
      success:
        skipped > 0
          ? `${created.length} item(ns) importado(s). ${skipped} nao couberam no limite do plano.`
          : `${created.length} item(ns) importado(s).`,
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao importar." };
  }
}
