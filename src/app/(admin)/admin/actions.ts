"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertSuperAdmin } from "@/lib/guards";
import {
  SETTING_KEYS, deleteSetting, getEvolutionGoServer, getOpenAiConfig, setSetting,
} from "@/lib/settings";
import { testOpenAiKey } from "@/ai/openai";
import { request } from "@/channels/http";

export type AdminState = { error?: string; success?: string };

// --- Integracao com o ChatGPT ---------------------------------------------

export async function saveOpenAiSettings(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  try {
    await assertSuperAdmin();

    const apiKey = String(formData.get("apiKey") ?? "").trim();
    const orgId = String(formData.get("orgId") ?? "").trim();
    const baseUrl = String(formData.get("baseUrl") ?? "").trim();
    const defaultModel = String(formData.get("defaultModel") ?? "").trim();
    const embeddingModel = String(formData.get("embeddingModel") ?? "").trim();

    // Campo em branco significa "mantenha a chave atual", nao "apague".
    if (apiKey && apiKey !== "********") {
      const check = await testOpenAiKey(apiKey, baseUrl || undefined, defaultModel || undefined);
      if (!check.ok) return { error: check.message };
      await setSetting(SETTING_KEYS.OPENAI_API_KEY, apiKey, true);
    }

    if (orgId) await setSetting(SETTING_KEYS.OPENAI_ORG_ID, orgId, true);
    else await deleteSetting(SETTING_KEYS.OPENAI_ORG_ID);

    if (baseUrl) await setSetting(SETTING_KEYS.OPENAI_BASE_URL, baseUrl);
    else await deleteSetting(SETTING_KEYS.OPENAI_BASE_URL);

    if (defaultModel) await setSetting(SETTING_KEYS.OPENAI_DEFAULT_MODEL, defaultModel);
    if (embeddingModel) await setSetting(SETTING_KEYS.OPENAI_EMBEDDING_MODEL, embeddingModel);

    revalidatePath("/admin/integracoes");
    return { success: "Configuracao da OpenAI salva e validada." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao salvar." };
  }
}

/// Revalida a chave que ja esta salva, sem exigir que o admin cole de novo.
///
/// Existe para o caso mais comum depois de um erro de cota: adicionar credito
/// na OpenAI e querer confirmar que agora funciona.
export async function testStoredOpenAiKey(): Promise<AdminState> {
  try {
    await assertSuperAdmin();
    const config = await getOpenAiConfig();

    if (!config.apiKey) return { error: "Nenhuma chave cadastrada." };

    const check = await testOpenAiKey(config.apiKey, config.baseURL, config.defaultModel);
    return check.ok ? { success: check.message } : { error: check.message };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao testar." };
  }
}

export async function removeOpenAiKey(): Promise<AdminState> {
  try {
    await assertSuperAdmin();
    await deleteSetting(SETTING_KEYS.OPENAI_API_KEY);
    revalidatePath("/admin/integracoes");
    return { success: "Chave removida. A IA parou de responder em todas as empresas." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}

// --- Servidor de WhatsApp (Evolution Go) ------------------------------------

/// Servidor onde as instancias de WhatsApp dos clientes sao criadas.
///
/// A chave aqui e a GLOBAL_API_KEY: ela abre todas as instancias do servidor.
/// Fica so nesta camada — o canal de cada empresa guarda apenas o token da
/// instancia dele.
export async function saveEvolutionGoSettings(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  try {
    await assertSuperAdmin();

    const baseUrl = String(formData.get("baseUrl") ?? "").trim().replace(/\/+$/, "");
    const apiKey = String(formData.get("apiKey") ?? "").trim();

    if (!baseUrl) return { error: "Informe a URL do servidor." };
    if (!/^https?:\/\//i.test(baseUrl)) {
      return { error: "A URL precisa comecar com http:// ou https://." };
    }

    // Campo em branco significa "mantenha a chave atual", nao "apague".
    const current = await getEvolutionGoServer();
    const effectiveKey = apiKey && apiKey !== "********" ? apiKey : current?.apiKey;
    if (!effectiveKey) return { error: "Informe a GLOBAL_API_KEY do servidor." };

    const check = await testEvolutionGoServer(baseUrl, effectiveKey);
    if (!check.ok) return { error: check.message };

    await setSetting(SETTING_KEYS.EVOLUTION_GO_BASE_URL, baseUrl);
    await setSetting(SETTING_KEYS.EVOLUTION_GO_API_KEY, effectiveKey, true);

    revalidatePath("/admin/integracoes");
    return { success: check.message };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao salvar." };
  }
}

export async function testStoredEvolutionGo(): Promise<AdminState> {
  try {
    await assertSuperAdmin();
    const server = await getEvolutionGoServer();
    if (!server) return { error: "Nenhum servidor cadastrado." };

    const check = await testEvolutionGoServer(server.baseUrl, server.apiKey);
    return check.ok ? { success: check.message } : { error: check.message };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao testar." };
  }
}

export async function removeEvolutionGoSettings(): Promise<AdminState> {
  try {
    await assertSuperAdmin();
    await deleteSetting(SETTING_KEYS.EVOLUTION_GO_BASE_URL);
    await deleteSetting(SETTING_KEYS.EVOLUTION_GO_API_KEY);
    revalidatePath("/admin/integracoes");
    return {
      success:
        "Servidor removido. Ninguem consegue criar novos canais de WhatsApp por QR code — os ja conectados continuam funcionando.",
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}

/// `/instance/all` exige a chave global, entao valida URL e chave de uma vez.
async function testEvolutionGoServer(
  baseUrl: string,
  apiKey: string,
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await request<{ data?: unknown[] }>(`${baseUrl}/instance/all`, {
      headers: { apikey: apiKey },
      timeoutMs: 12_000,
    });
    const total = Array.isArray(res?.data) ? res.data.length : 0;
    return {
      ok: true,
      message: `Servidor respondeu. ${total} ${total === 1 ? "instancia" : "instancias"} no momento.`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message: message.includes("401")
        ? "O servidor respondeu, mas recusou a chave. Confira a GLOBAL_API_KEY."
        : `Nao consegui falar com o servidor: ${message}`,
    };
  }
}

// --- Empresas --------------------------------------------------------------

export async function toggleCompanyActive(companyId: string): Promise<AdminState> {
  try {
    await assertSuperAdmin();
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { isActive: true },
    });
    if (!company) return { error: "Empresa nao encontrada." };

    await prisma.company.update({
      where: { id: companyId },
      data: { isActive: !company.isActive },
    });

    revalidatePath("/admin");
    return {
      success: company.isActive
        ? "Empresa desativada. Ninguem dela consegue mais entrar."
        : "Empresa reativada.",
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao alterar." };
  }
}

export async function changeCompanyPlan(
  companyId: string,
  planId: string,
): Promise<AdminState> {
  try {
    await assertSuperAdmin();
    const plan = await prisma.plan.findUnique({ where: { id: planId }, select: { id: true } });
    if (!plan) return { error: "Plano nao encontrado." };

    await prisma.subscription.upsert({
      where: { companyId },
      create: { companyId, planId, status: "ACTIVE" },
      update: { planId },
    });

    revalidatePath("/admin");
    return { success: "Plano atualizado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao alterar o plano." };
  }
}

export async function resetCompanyOwnerPassword(
  _prev: AdminState,
  formData: FormData,
): Promise<AdminState> {
  try {
    await assertSuperAdmin();
    const userId = String(formData.get("userId") ?? "");
    const password = String(formData.get("password") ?? "");
    if (password.length < 8) return { error: "A senha precisa ter ao menos 8 caracteres." };

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) return { error: "Usuario nao encontrado." };

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(password, 10) },
    });

    revalidatePath("/admin");
    return { success: "Senha redefinida." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao redefinir." };
  }
}

// --- Planos ----------------------------------------------------------------

const planSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do plano."),
  slug: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z0-9-]+$/, "O identificador aceita apenas letras minusculas, numeros e hifen."),
  description: z.string().trim().max(300).optional(),
  priceCents: z.coerce.number().int().min(0),
  maxUsers: z.coerce.number().int().min(-1),
  maxChannels: z.coerce.number().int().min(-1),
  maxMonthlyMessages: z.coerce.number().int().min(-1),
  maxKnowledgeItems: z.coerce.number().int().min(-1),
  sortOrder: z.coerce.number().int().min(0),
  isActive: z.boolean(),
});

const CHANNEL_TYPES = ["EVOLUTION_GO", "EVOLUTION", "ZAPI", "META_WHATSAPP", "INSTAGRAM"] as const;

export async function savePlan(_prev: AdminState, formData: FormData): Promise<AdminState> {
  try {
    await assertSuperAdmin();

    const parsed = planSchema.safeParse({
      name: formData.get("name"),
      slug: formData.get("slug"),
      description: formData.get("description") || undefined,
      priceCents: formData.get("priceCents"),
      maxUsers: formData.get("maxUsers"),
      maxChannels: formData.get("maxChannels"),
      maxMonthlyMessages: formData.get("maxMonthlyMessages"),
      maxKnowledgeItems: formData.get("maxKnowledgeItems"),
      sortOrder: formData.get("sortOrder"),
      isActive: formData.get("isActive") === "on",
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const allowedChannels = CHANNEL_TYPES.filter(
      (type) => formData.get(`channel_${type}`) === "on",
    );

    const id = String(formData.get("id") ?? "");

    if (id) {
      await prisma.plan.update({
        where: { id },
        data: { ...parsed.data, description: parsed.data.description ?? null, allowedChannels },
      });
    } else {
      const existing = await prisma.plan.findUnique({
        where: { slug: parsed.data.slug },
        select: { id: true },
      });
      if (existing) return { error: "Ja existe um plano com este identificador." };

      await prisma.plan.create({
        data: { ...parsed.data, description: parsed.data.description ?? null, allowedChannels },
      });
    }

    revalidatePath("/admin/planos");
    return { success: "Plano salvo." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao salvar o plano." };
  }
}

export async function deletePlan(planId: string): Promise<AdminState> {
  try {
    await assertSuperAdmin();

    const inUse = await prisma.subscription.count({ where: { planId } });
    if (inUse > 0) {
      return {
        error: `Este plano tem ${inUse} empresa(s) assinante(s). Mova-as antes de remover, ou apenas desative o plano.`,
      };
    }

    await prisma.plan.delete({ where: { id: planId } });
    revalidatePath("/admin/planos");
    return { success: "Plano removido." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}
