import OpenAI from "openai";
import { getOpenAiConfig } from "@/lib/settings";

export class MissingOpenAiKeyError extends Error {
  constructor() {
    super(
      "Nenhuma chave da OpenAI configurada. O administrador da plataforma precisa cadastra-la em /admin/settings.",
    );
    this.name = "MissingOpenAiKeyError";
  }
}

/// Cliente da OpenAI montado a partir da configuracao global do SaaS.
/// A chave nunca vem do tenant: fica so no painel do superadmin.
export async function openaiClient(): Promise<{
  client: OpenAI;
  defaultModel: string;
  embeddingModel: string;
}> {
  const config = await getOpenAiConfig();
  if (!config.apiKey) throw new MissingOpenAiKeyError();

  const client = new OpenAI({
    apiKey: config.apiKey,
    organization: config.orgId,
    baseURL: config.baseURL,
    maxRetries: 2,
    timeout: 60_000,
  });

  return {
    client,
    defaultModel: config.defaultModel,
    embeddingModel: config.embeddingModel,
  };
}

export { AVAILABLE_MODELS } from "./models";

/// Valida a chave de ponta a ponta.
///
/// Sao duas checagens distintas, e a segunda existe porque a primeira nao
/// basta: `models.list()` responde normalmente em conta SEM CREDITO. Se
/// paramos ali, o admin salva achando que esta tudo certo e so descobre o
/// problema quando um cliente manda mensagem e a conversa cai na fila humana.
/// A geracao minima abaixo custa fracao de centavo e revela isso na hora.
export async function testOpenAiKey(
  apiKey: string,
  baseURL?: string,
  model = "gpt-4o-mini",
): Promise<{ ok: boolean; message: string }> {
  const client = new OpenAI({ apiKey, baseURL, maxRetries: 0, timeout: 20_000 });

  let modelCount = 0;
  try {
    const models = await client.models.list();
    modelCount = models.data?.length ?? 0;
  } catch (err) {
    return {
      ok: false,
      message: `A OpenAI recusou a chave: ${describeError(err)}. Confira se copiou a chave inteira.`,
    };
  }

  try {
    await client.chat.completions.create({
      model,
      max_tokens: 1,
      messages: [{ role: "user", content: "ok" }],
    });
  } catch (err) {
    const message = describeError(err);

    if (isQuotaError(err)) {
      return {
        ok: false,
        message:
          "A chave e valida, mas a conta da OpenAI esta sem credito. Adicione saldo em " +
          "platform.openai.com/settings/organization/billing e salve de novo. " +
          "Assinatura do ChatGPT Plus nao vale para a API.",
      };
    }

    if (isModelAccessError(err)) {
      return {
        ok: false,
        message: `A chave e valida, mas esta conta nao tem acesso ao modelo "${model}". Escolha outro modelo padrao.`,
      };
    }

    return { ok: false, message: `A chave autenticou, mas a geracao falhou: ${message}` };
  }

  return {
    ok: true,
    message: `Chave valida e com credito. ${modelCount} modelo(s) disponiveis.`,
  };
}

function describeError(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message).slice(0, 300);
  }
  return String(err).slice(0, 300);
}

function isQuotaError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const code = String((err as { code?: string })?.code ?? "");
  return status === 429 || code === "insufficient_quota" || /quota|billing/i.test(describeError(err));
}

function isModelAccessError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const code = String((err as { code?: string })?.code ?? "");
  return status === 404 || code === "model_not_found" || /does not exist|do not have access/i.test(describeError(err));
}
