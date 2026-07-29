"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertCompanyActor } from "@/lib/guards";
import { businessHoursSchema, DAY_KEYS } from "@/ai/business-hours";

export type AiState = { error?: string; success?: string };

const schema = z.object({
  name: z.string().trim().min(1, "Informe o nome da secretaria.").max(60),
  persona: z.string().trim().min(10, "Descreva a personalidade com pelo menos 10 caracteres."),
  businessInfo: z.string().trim().max(6000).optional(),
  guidelines: z.string().trim().max(6000).optional(),
  model: z.string().min(1),
  temperature: z.coerce.number().min(0).max(1),
  maxTokens: z.coerce.number().int().min(100).max(4000),
  historyWindow: z.coerce.number().int().min(4).max(60),
  greetingMessage: z.string().trim().max(1000).optional(),
  fallbackMessage: z.string().trim().min(1, "Informe a mensagem de fallback."),
  handoffMessage: z.string().trim().min(1, "Informe a mensagem de transferencia."),
  offHoursMessage: z.string().trim().max(1000).optional(),
  isEnabled: z.boolean(),
  debounceSeconds: z.coerce.number().int().min(0).max(60),
  maxTurnsBeforeHandoff: z.coerce.number().int().min(0).max(50),
  queueOutsideHours: z.boolean(),
  transcribeAudio: z.boolean(),
  analyzeImages: z.boolean(),
  readDocuments: z.boolean(),
  transcriptionModel: z.string().min(1),
  visionModel: z.string().min(1),
  splitLongReplies: z.boolean(),
  simulateTyping: z.boolean(),
  typingCharsPerSecond: z.coerce.number().int().min(5).max(200),
  maxTypingDelayMs: z.coerce.number().int().min(500).max(20000),
});

export async function saveAiAgent(_prev: AiState, formData: FormData): Promise<AiState> {
  let actor;
  try {
    actor = await assertCompanyActor("ADMIN");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Sem permissao." };
  }

  const parsed = schema.safeParse({
    name: formData.get("name"),
    persona: formData.get("persona"),
    businessInfo: formData.get("businessInfo") || undefined,
    guidelines: formData.get("guidelines") || undefined,
    model: formData.get("model"),
    temperature: formData.get("temperature"),
    maxTokens: formData.get("maxTokens"),
    historyWindow: formData.get("historyWindow"),
    greetingMessage: formData.get("greetingMessage") || undefined,
    fallbackMessage: formData.get("fallbackMessage"),
    handoffMessage: formData.get("handoffMessage"),
    offHoursMessage: formData.get("offHoursMessage") || undefined,
    isEnabled: formData.get("isEnabled") === "on",
    debounceSeconds: formData.get("debounceSeconds"),
    maxTurnsBeforeHandoff: formData.get("maxTurnsBeforeHandoff"),
    queueOutsideHours: formData.get("queueOutsideHours") === "on",
    transcribeAudio: formData.get("transcribeAudio") === "on",
    analyzeImages: formData.get("analyzeImages") === "on",
    readDocuments: formData.get("readDocuments") === "on",
    transcriptionModel: formData.get("transcriptionModel"),
    visionModel: formData.get("visionModel"),
    splitLongReplies: formData.get("splitLongReplies") === "on",
    simulateTyping: formData.get("simulateTyping") === "on",
    typingCharsPerSecond: formData.get("typingCharsPerSecond"),
    maxTypingDelayMs: formData.get("maxTypingDelayMs"),
  });

  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const keywords = String(formData.get("handoffKeywords") ?? "")
    .split(",")
    .map((keyword) => keyword.trim())
    .filter(Boolean)
    .slice(0, 30);

  const businessHours = readBusinessHours(formData);

  await prisma.aiAgent.upsert({
    where: { companyId: actor.companyId },
    create: {
      companyId: actor.companyId,
      ...parsed.data,
      handoffKeywords: keywords,
      businessHours: businessHours ?? undefined,
    },
    update: {
      ...parsed.data,
      handoffKeywords: keywords,
      businessHours: businessHours ?? undefined,
    },
  });

  revalidatePath("/ia");
  return { success: "Configuracao da secretaria salva." };
}

/// Le a grade de horarios do formulario: para cada dia, um checkbox de
/// "aberto" mais os campos de inicio e fim.
function readBusinessHours(formData: FormData) {
  const hours: Record<string, [string, string]> = {};

  for (const day of DAY_KEYS) {
    if (formData.get(`hours_${day}_open`) !== "on") continue;
    const start = String(formData.get(`hours_${day}_start`) ?? "").trim();
    const end = String(formData.get(`hours_${day}_end`) ?? "").trim();
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) continue;
    hours[day] = [start, end];
  }

  const parsed = businessHoursSchema.safeParse(hours);
  return parsed.success ? parsed.data : null;
}
