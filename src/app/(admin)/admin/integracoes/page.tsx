import { requireSuperAdmin } from "@/lib/guards";
import { SETTING_KEYS, getSetting } from "@/lib/settings";
import { maskSecret } from "@/lib/crypto";
import { OpenAiForm } from "./openai-form";
import { EvolutionGoForm } from "./evolution-go-form";

export const metadata = { title: "Integracoes — Painel da Plataforma" };
export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  await requireSuperAdmin();

  const [apiKey, orgId, baseUrl, defaultModel, embeddingModel, evoBaseUrl, evoApiKey] =
    await Promise.all([
      getSetting(SETTING_KEYS.OPENAI_API_KEY),
      getSetting(SETTING_KEYS.OPENAI_ORG_ID),
      getSetting(SETTING_KEYS.OPENAI_BASE_URL),
      getSetting(SETTING_KEYS.OPENAI_DEFAULT_MODEL),
      getSetting(SETTING_KEYS.OPENAI_EMBEDDING_MODEL),
      getSetting(SETTING_KEYS.EVOLUTION_GO_BASE_URL),
      getSetting(SETTING_KEYS.EVOLUTION_GO_API_KEY),
    ]);

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Integracoes</h1>
        <p className="page-subtitle">
          Credenciais da plataforma. Ficam criptografadas no banco e nunca sao expostas aos
          clientes.
        </p>
      </header>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6">
        <OpenAiForm
          hasKey={Boolean(apiKey)}
          maskedKey={apiKey ? maskSecret(apiKey) : ""}
          defaults={{
            orgId: orgId ?? "",
            baseUrl: baseUrl ?? "",
            defaultModel: defaultModel ?? "gpt-4o-mini",
            embeddingModel: embeddingModel ?? "text-embedding-3-small",
          }}
        />

        <EvolutionGoForm
          hasServer={Boolean(evoBaseUrl && evoApiKey)}
          maskedKey={evoApiKey ? maskSecret(evoApiKey) : ""}
          baseUrl={evoBaseUrl ?? ""}
        />
      </div>
    </>
  );
}
