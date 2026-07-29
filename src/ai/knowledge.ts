import type { KnowledgeItem } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sha256 } from "@/lib/crypto";
import { openaiClient } from "./openai";

/// Texto que representa o item na busca: para FAQ, pergunta + resposta.
function indexableText(item: Pick<KnowledgeItem, "title" | "content" | "question">): string {
  return [item.title, item.question, item.content].filter(Boolean).join("\n");
}

export async function embedText(text: string): Promise<number[]> {
  const { client, embeddingModel } = await openaiClient();
  const res = await client.embeddings.create({
    model: embeddingModel,
    input: text.slice(0, 8000),
  });
  return res.data[0].embedding;
}

/// Gera (ou regenera) o embedding de um item. Pula quando o conteudo nao mudou,
/// para nao pagar embedding a cada save de formulario.
export async function reindexKnowledgeItem(itemId: string): Promise<void> {
  const item = await prisma.knowledgeItem.findUnique({ where: { id: itemId } });
  if (!item) return;

  const text = indexableText(item);
  const hash = sha256(text);
  if (item.contentHash === hash && item.embedding.length > 0) return;

  try {
    const embedding = await embedText(text);
    await prisma.knowledgeItem.update({
      where: { id: itemId },
      data: { embedding, contentHash: hash },
    });
  } catch (err) {
    // Sem embedding o item ainda funciona: a busca cai para palavra-chave.
    console.error(`[knowledge] falha ao indexar ${itemId}:`, err);
    await prisma.knowledgeItem.update({
      where: { id: itemId },
      data: { embedding: [], contentHash: null },
    });
  }
}

export type KnowledgeHit = {
  id: string;
  title: string;
  content: string;
  question: string | null;
  score: number;
};

/// Busca os trechos mais relevantes da base da empresa.
///
/// O ranking roda em memoria: a base por tenant e pequena (dezenas a poucas
/// centenas de itens) e isso evita depender da extensao pgvector. Se um cliente
/// crescer muito, so este arquivo precisa mudar.
export async function searchKnowledge(
  companyId: string,
  query: string,
  limit = 5,
): Promise<KnowledgeHit[]> {
  const items = await prisma.knowledgeItem.findMany({
    where: { companyId, isActive: true },
    select: { id: true, title: true, content: true, question: true, embedding: true },
  });
  if (items.length === 0) return [];

  let queryVector: number[] | null = null;
  try {
    queryVector = await embedText(query);
  } catch (err) {
    console.error("[knowledge] embedding da consulta falhou, usando busca textual", err);
  }

  const scored = items.map((item) => {
    const score =
      queryVector && item.embedding.length > 0
        ? cosine(queryVector, item.embedding)
        : keywordScore(query, indexableText(item));
    return { ...item, score };
  });

  return scored
    .filter((item) => item.score > 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ id, title, content, question, score }) => ({ id, title, content, question, score }));
}

function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/// Fallback quando nao ha embedding: sobreposicao de termos normalizada.
function keywordScore(query: string, text: string): number {
  const terms = tokenize(query);
  if (terms.length === 0) return 0;
  const haystack = new Set(tokenize(text));
  const hits = terms.filter((term) => haystack.has(term)).length;
  return hits / terms.length;
}

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "a", "o", "as", "os", "e", "ou", "um", "uma",
  "para", "por", "com", "sem", "que", "em", "no", "na", "nos", "nas", "se",
  "eu", "voce", "vc", "meu", "minha", "qual", "quais", "como", "quando", "onde",
]);

function tokenize(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

export function formatKnowledgeForPrompt(hits: KnowledgeHit[]): string {
  if (hits.length === 0) return "";
  return hits
    .map((hit, index) => {
      const header = hit.question ? `${hit.title} — ${hit.question}` : hit.title;
      return `[${index + 1}] ${header}\n${hit.content}`;
    })
    .join("\n\n");
}
