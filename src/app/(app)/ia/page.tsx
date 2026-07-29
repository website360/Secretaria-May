import { prisma } from "@/lib/prisma";
import { requireCompanyActor, hasAtLeast } from "@/lib/guards";
import { getOpenAiApiKey } from "@/lib/settings";
import { parseBusinessHours, DEFAULT_BUSINESS_HOURS } from "@/ai/business-hours";
import { AiAgentForm } from "./ai-form";

export const metadata = { title: "Secretaria IA — Configuracao" };
export const dynamic = "force-dynamic";

export default async function AiPage() {
  const actor = await requireCompanyActor();
  const canEdit = hasAtLeast(actor.role, "ADMIN");

  const [agent, hasKey, knowledgeCount] = await Promise.all([
    prisma.aiAgent.findUnique({ where: { companyId: actor.companyId } }),
    getOpenAiApiKey().then(Boolean),
    prisma.knowledgeItem.count({ where: { companyId: actor.companyId, isActive: true } }),
  ]);

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Secretaria IA</h1>
        <p className="page-subtitle">
          Defina quem e a sua secretaria, como ela fala e quando ela deve passar o atendimento para
          uma pessoa.
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="space-y-4">
          {!hasKey ? (
            <div className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
              A integracao com o ChatGPT ainda nao foi configurada pelo administrador da
              plataforma. A secretaria nao vai responder ate que isso seja feito — os atendimentos
              caem direto na fila humana.
            </div>
          ) : null}

          {knowledgeCount === 0 ? (
            <div className="rounded-lg bg-sky-500/10 px-4 py-3 text-sm text-sky-700 dark:text-sky-400">
              A base de conhecimento esta vazia. Sem ela, a secretaria nao tem o que responder sobre
              o seu negocio. Cadastre os itens em <strong>Treinamento</strong>.
            </div>
          ) : null}

          <AiAgentForm
            canEdit={canEdit}
            defaults={{
              name: agent?.name ?? "Secretaria",
              persona:
                agent?.persona ??
                "Voce e uma secretaria virtual cordial, objetiva e prestativa.",
              businessInfo: agent?.businessInfo ?? "",
              guidelines: agent?.guidelines ?? "",
              model: agent?.model ?? "gpt-4o-mini",
              temperature: agent?.temperature ?? 0.4,
              maxTokens: agent?.maxTokens ?? 600,
              historyWindow: agent?.historyWindow ?? 20,
              greetingMessage: agent?.greetingMessage ?? "",
              fallbackMessage:
                agent?.fallbackMessage ??
                "Nao consegui entender. Vou chamar um atendente para te ajudar.",
              handoffMessage:
                agent?.handoffMessage ??
                "Ja estou transferindo voce para um de nossos atendentes. Um momento, por favor.",
              offHoursMessage: agent?.offHoursMessage ?? "",
              isEnabled: agent?.isEnabled ?? true,
              debounceSeconds: agent?.debounceSeconds ?? 6,
              maxTurnsBeforeHandoff: agent?.maxTurnsBeforeHandoff ?? 0,
              queueOutsideHours: agent?.queueOutsideHours ?? true,
              handoffKeywords: (agent?.handoffKeywords ?? [
                "atendente",
                "humano",
                "falar com alguem",
                "pessoa",
              ]).join(", "),
              businessHours: parseBusinessHours(agent?.businessHours) ?? DEFAULT_BUSINESS_HOURS,
              transcribeAudio: agent?.transcribeAudio ?? true,
              analyzeImages: agent?.analyzeImages ?? true,
              readDocuments: agent?.readDocuments ?? true,
              transcriptionModel: agent?.transcriptionModel ?? "gpt-4o-mini-transcribe",
              visionModel: agent?.visionModel ?? "gpt-4o-mini",
              splitLongReplies: agent?.splitLongReplies ?? true,
              simulateTyping: agent?.simulateTyping ?? true,
              typingCharsPerSecond: agent?.typingCharsPerSecond ?? 28,
              maxTypingDelayMs: agent?.maxTypingDelayMs ?? 4500,
            }}
          />
        </div>
      </div>
    </>
  );
}
