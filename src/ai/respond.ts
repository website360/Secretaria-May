import type OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { prisma } from "@/lib/prisma";
import { getProvider } from "@/channels/registry";
import { isWithinBusinessHours, parseBusinessHours } from "./business-hours";
import { formatKnowledgeForPrompt, searchKnowledge } from "./knowledge";
import { openaiClient } from "./openai";
import { AI_TOOLS, buildSystemPrompt } from "./prompt";
import { renderMediaForAi } from "@/services/media";

export type AiOutcome = {
  /// Mensagens a enviar ao contato, na ordem.
  replies: string[];
  /// Preenchido quando a IA decidiu transferir.
  handoff?: { reason: string; summary: string };
  /// Preenchido quando a IA encerrou o atendimento.
  resolved?: { summary: string };
  contactUpdates?: { name?: string; email?: string; note?: string };
  tokensIn: number;
  tokensOut: number;
};

const MAX_TOOL_ROUNDS = 3;

/// Gera a resposta da secretaria para o estado atual da conversa.
/// Nao envia nada nem grava mensagem: quem chama decide o que fazer com o
/// resultado. Isso mantem a funcao testavel e sem efeito colateral escondido.
export async function generateReply(conversationId: string): Promise<AiOutcome | null> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      company: { select: { id: true, name: true, timezone: true } },
      contact: true,
      channel: true,
    },
  });
  if (!conversation) return null;

  const agent = await prisma.aiAgent.findUnique({
    where: { companyId: conversation.companyId },
  });
  if (!agent || !agent.isEnabled) return null;

  const rawHistory = await prisma.message.findMany({
    where: { conversationId, isInternal: false },
    orderBy: { createdAt: "desc" },
    take: Math.max(4, agent.historyWindow),
    select: {
      senderType: true,
      content: true,
      direction: true,
      createdAt: true,
      type: true,
      transcript: true,
      mediaStatus: true,
      mediaError: true,
      mediaFileName: true,
      mediaDurationSeconds: true,
    },
  });
  rawHistory.reverse();

  // Uma midia ainda em processamento significa que a transcricao esta a
  // caminho. Responder agora seria responder no escuro; o job da midia
  // reagenda esta resposta assim que terminar.
  const hasPendingMedia = rawHistory.some(
    (message) => message.direction === "INBOUND" && message.mediaStatus === "PENDING",
  );
  if (hasPendingMedia) return null;

  // A IA le a transcricao do audio e a descricao da imagem, nunca o rotulo
  // "[audio recebido]". E o que permite atender quem prefere falar em vez de
  // escrever sem tratar essa pessoa pior.
  const history = rawHistory.map((message) => ({
    direction: message.direction,
    senderType: message.senderType,
    text: message.direction === "INBOUND" ? renderMediaForAi(message) : message.content,
  }));

  const lastInbound = [...history].reverse().find((m) => m.direction === "INBOUND");
  if (!lastInbound) return null;

  const withinHours = isWithinBusinessHours(
    parseBusinessHours(agent.businessHours),
    conversation.company.timezone,
  );

  /// Aplica a politica de horario a um handoff antes de devolve-lo.
  /// Fora do expediente com `queueOutsideHours` desligado, a empresa nao quer
  /// fila acumulada: a secretaria avisa e segue conduzindo.
  const withHoursPolicy = (outcome: AiOutcome): AiOutcome => {
    if (withinHours || !outcome.handoff) return outcome;
    if (agent.offHoursMessage?.trim()) outcome.replies.push(agent.offHoursMessage.trim());
    if (!agent.queueOutsideHours) delete outcome.handoff;
    return outcome;
  };

  const keywordHandoff = matchHandoffKeyword(lastInbound.text, agent.handoffKeywords);
  if (keywordHandoff) {
    return withHoursPolicy({
      replies: [agent.handoffMessage],
      handoff: { reason: "Cliente pediu atendimento humano", summary: lastInbound.text.slice(0, 300) },
      tokensIn: 0,
      tokensOut: 0,
    });
  }

  if (agent.maxTurnsBeforeHandoff > 0) {
    const aiTurns = history.filter((m) => m.senderType === "AI").length;
    if (aiTurns >= agent.maxTurnsBeforeHandoff) {
      return withHoursPolicy({
        replies: [agent.handoffMessage],
        handoff: {
          reason: `Limite de ${agent.maxTurnsBeforeHandoff} respostas automaticas atingido`,
          summary: lastInbound.text.slice(0, 300),
        },
        tokensIn: 0,
        tokensOut: 0,
      });
    }
  }

  const knowledgeHits = await searchKnowledge(conversation.companyId, lastInbound.text, 5);

  const systemPrompt = buildSystemPrompt({
    company: conversation.company,
    agent,
    contactName: conversation.contact.name,
    channelLabel: getProvider(conversation.channel.type).label,
    knowledge: formatKnowledgeForPrompt(knowledgeHits),
    conversationSummary: conversation.aiSummary,
    withinBusinessHours: withinHours,
  });

  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...history.map<ChatCompletionMessageParam>((m) => ({
      role: m.direction === "INBOUND" ? "user" : "assistant",
      content: m.text,
    })),
  ];

  const { client, defaultModel } = await openaiClient();

  const outcome: AiOutcome = { replies: [], tokensIn: 0, tokensOut: 0 };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const completion = await client.chat.completions.create({
      model: agent.model || defaultModel,
      temperature: agent.temperature,
      max_tokens: agent.maxTokens,
      messages,
      tools: AI_TOOLS,
      tool_choice: "auto",
    });

    outcome.tokensIn += completion.usage?.prompt_tokens ?? 0;
    outcome.tokensOut += completion.usage?.completion_tokens ?? 0;

    const choice = completion.choices[0];
    const message = choice?.message;
    if (!message) break;

    if (message.content?.trim()) {
      outcome.replies.push(...splitReply(message.content, agent.splitLongReplies));
    }

    const toolCalls = message.tool_calls ?? [];
    if (toolCalls.length === 0) break;

    messages.push(message);

    let shouldStop = false;
    for (const call of toolCalls) {
      const result = applyToolCall(call, agent.handoffMessage, outcome);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result.toolResponse,
      });
      if (result.stop) shouldStop = true;
    }

    if (shouldStop) break;
  }

  // Modelo devolveu so tool call sem texto: nao deixamos o cliente no vacuo.
  if (outcome.replies.length === 0) {
    if (outcome.handoff) outcome.replies.push(agent.handoffMessage);
    else outcome.replies.push(agent.fallbackMessage);
  }

  return withHoursPolicy(outcome);
}

// ---------------------------------------------------------------------------

type ToolCall = OpenAI.Chat.Completions.ChatCompletionMessageToolCall;

function applyToolCall(
  call: ToolCall,
  handoffMessage: string,
  outcome: AiOutcome,
): { toolResponse: string; stop: boolean } {
  if (call.type !== "function") return { toolResponse: "ferramenta desconhecida", stop: false };

  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(call.function.arguments || "{}");
  } catch {
    return { toolResponse: "argumentos invalidos", stop: false };
  }

  switch (call.function.name) {
    case "transferir_para_humano": {
      outcome.handoff = {
        reason: String(args.motivo ?? "Transferencia solicitada pela IA").slice(0, 200),
        summary: String(args.resumo ?? "").slice(0, 1000),
      };
      // Encerra o loop: quem assume agora e o humano.
      if (outcome.replies.length === 0) outcome.replies.push(handoffMessage);
      return { toolResponse: "transferencia registrada", stop: true };
    }

    case "registrar_dados_do_contato": {
      outcome.contactUpdates = {
        ...outcome.contactUpdates,
        name: typeof args.nome === "string" && args.nome.trim() ? args.nome.trim() : undefined,
        email: typeof args.email === "string" && args.email.trim() ? args.email.trim() : undefined,
        note:
          typeof args.observacao === "string" && args.observacao.trim()
            ? args.observacao.trim()
            : undefined,
      };
      return { toolResponse: "dados salvos", stop: false };
    }

    case "encerrar_atendimento": {
      outcome.resolved = { summary: String(args.resumo ?? "").slice(0, 1000) };
      return { toolResponse: "atendimento encerrado", stop: true };
    }

    default:
      return { toolResponse: "ferramenta desconhecida", stop: false };
  }
}

const MAX_REPLY_CHUNKS = 3;
/// Abaixo disso nao vale quebrar: vira sequencia de mensagens picadas, que
/// parece mais robo do que um paragrafo unico.
const MIN_CHUNK_CHARS = 40;

/// Quebra a resposta em mensagens curtas, seguindo as linhas em branco que o
/// modelo foi instruido a usar.
///
/// Uma pessoa nao manda um bloco de oito linhas de uma vez — manda duas ou
/// tres mensagens. E a diferenca visivel entre um atendimento e um formulario.
function splitReply(content: string, enabled: boolean): string[] {
  const text = content.trim();
  if (!text) return [];
  if (!enabled) return [text];

  const chunks = text
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  if (chunks.length <= 1) return [text];

  // Junta fragmentos curtos demais ao bloco anterior e respeita o teto.
  const merged: string[] = [];
  for (const chunk of chunks) {
    const last = merged[merged.length - 1];
    if (last && (chunk.length < MIN_CHUNK_CHARS || merged.length >= MAX_REPLY_CHUNKS)) {
      merged[merged.length - 1] = `${last}\n${chunk}`;
    } else {
      merged.push(chunk);
    }
  }

  return merged;
}

function matchHandoffKeyword(text: string, keywords: string[]): boolean {
  if (keywords.length === 0) return false;
  const normalized = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  return keywords.some((keyword) => {
    const k = keyword
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
    return k.length > 0 && normalized.includes(k);
  });
}
