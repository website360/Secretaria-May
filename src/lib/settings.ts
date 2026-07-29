import { prisma } from "./prisma";
import { decrypt, encrypt } from "./crypto";
import { env } from "./env";

export const SETTING_KEYS = {
  OPENAI_API_KEY: "openai.api_key",
  OPENAI_ORG_ID: "openai.org_id",
  OPENAI_BASE_URL: "openai.base_url",
  OPENAI_DEFAULT_MODEL: "openai.default_model",
  OPENAI_EMBEDDING_MODEL: "openai.embedding_model",

  // Servidor Evolution Go da plataforma. O cliente nunca ve estes valores: e
  // com eles que criamos a instancia dele e mostramos o QR na tela de canais.
  EVOLUTION_GO_BASE_URL: "evolution_go.base_url",
  EVOLUTION_GO_API_KEY: "evolution_go.global_api_key",

  // Aparencia da tela de login. Publica por natureza: aparece antes de
  // qualquer autenticacao, entao nada aqui pode ser sensivel.
  BRAND_NAME: "brand.name",
  BRAND_LOGIN_MEDIA_TYPE: "brand.login_media_type", // gradient | image | video
  BRAND_LOGIN_MEDIA_KEY: "brand.login_media_key", // chave no storage
  BRAND_LOGIN_MEDIA_MIME: "brand.login_media_mime",
  BRAND_LOGIN_HEADLINE: "brand.login_headline",
  BRAND_LOGIN_HEADLINE_ACCENT: "brand.login_headline_accent",
  BRAND_LOGIN_DESCRIPTION: "brand.login_description",
  BRAND_LOGIN_OVERLAY: "brand.login_overlay", // 0-90, escurece a midia

  // Precos da OpenAI usados para calcular o custo por empresa no painel.
  PRICE_INPUT_PER_MILLION: "price.input_per_million",
  PRICE_OUTPUT_PER_MILLION: "price.output_per_million",
  PRICE_TRANSCRIPTION_PER_MINUTE: "price.transcription_per_minute",
  PRICE_EMBEDDING_PER_MILLION: "price.embedding_per_million",
  PRICE_USD_TO_BRL: "price.usd_to_brl",
} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];

export async function getSetting(key: SettingKey): Promise<string | null> {
  const row = await prisma.globalSetting.findUnique({ where: { key } });
  if (!row) return null;
  if (!row.encrypted) return row.value;
  try {
    return decrypt(row.value);
  } catch {
    // Chave de criptografia trocada: melhor tratar como ausente do que
    // derrubar todo o fluxo de resposta da IA.
    console.error(`[settings] falha ao descriptografar "${key}"`);
    return null;
  }
}

export async function setSetting(key: SettingKey, value: string, encrypted = false) {
  const stored = encrypted ? encrypt(value) : value;
  await prisma.globalSetting.upsert({
    where: { key },
    create: { key, value: stored, encrypted },
    update: { value: stored, encrypted },
  });
}

export async function deleteSetting(key: SettingKey) {
  await prisma.globalSetting.deleteMany({ where: { key } });
}

/// Chave da OpenAI: prioriza a cadastrada pelo superadmin no painel e cai
/// para a env var apenas em desenvolvimento.
export async function getOpenAiApiKey(): Promise<string | null> {
  const stored = await getSetting(SETTING_KEYS.OPENAI_API_KEY);
  if (stored) return stored;
  const fallback = env().OPENAI_API_KEY;
  return fallback ? fallback : null;
}

/// Servidor Evolution Go onde as instancias dos clientes sao criadas.
///
/// A `GLOBAL_API_KEY` daqui abre TODAS as instancias do servidor, entao ela
/// nunca sai desta camada: o canal do cliente guarda apenas o token da
/// instancia dele, que so enxerga o proprio numero.
export async function getEvolutionGoServer(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  const [baseUrl, apiKey] = await Promise.all([
    getSetting(SETTING_KEYS.EVOLUTION_GO_BASE_URL),
    getSetting(SETTING_KEYS.EVOLUTION_GO_API_KEY),
  ]);
  if (!baseUrl || !apiKey) return null;
  return { baseUrl: baseUrl.replace(/\/+$/, ""), apiKey };
}

export async function getOpenAiConfig() {
  const [apiKey, orgId, baseURL, defaultModel, embeddingModel] = await Promise.all([
    getOpenAiApiKey(),
    getSetting(SETTING_KEYS.OPENAI_ORG_ID),
    getSetting(SETTING_KEYS.OPENAI_BASE_URL),
    getSetting(SETTING_KEYS.OPENAI_DEFAULT_MODEL),
    getSetting(SETTING_KEYS.OPENAI_EMBEDDING_MODEL),
  ]);
  return {
    apiKey,
    orgId: orgId || undefined,
    baseURL: baseURL || undefined,
    defaultModel: defaultModel || "gpt-4o-mini",
    embeddingModel: embeddingModel || "text-embedding-3-small",
  };
}
