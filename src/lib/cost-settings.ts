import { SETTING_KEYS, getSetting } from "./settings";
import { DEFAULT_PRICING, type PricingConfig } from "./cost";

/// Leitura da tabela de precos salva pelo superadmin.
///
/// Separado de `cost.ts` porque toca o banco (e, por tabela, `node:crypto`):
/// so pode ser importado de Server Components e server actions.
export async function getPricing(): Promise<PricingConfig> {
  const [input, output, transcription, embedding, usd] = await Promise.all([
    getSetting(SETTING_KEYS.PRICE_INPUT_PER_MILLION),
    getSetting(SETTING_KEYS.PRICE_OUTPUT_PER_MILLION),
    getSetting(SETTING_KEYS.PRICE_TRANSCRIPTION_PER_MINUTE),
    getSetting(SETTING_KEYS.PRICE_EMBEDDING_PER_MILLION),
    getSetting(SETTING_KEYS.PRICE_USD_TO_BRL),
  ]);

  return {
    inputPerMillion: num(input, DEFAULT_PRICING.inputPerMillion),
    outputPerMillion: num(output, DEFAULT_PRICING.outputPerMillion),
    transcriptionPerMinute: num(transcription, DEFAULT_PRICING.transcriptionPerMinute),
    embeddingPerMillion: num(embedding, DEFAULT_PRICING.embeddingPerMillion),
    usdToBrl: num(usd, DEFAULT_PRICING.usdToBrl),
  };
}

/// Converte a configuracao salva em numero, caindo no padrao quando ela nao
/// existe.
///
/// A checagem de string vazia vem antes de propósito: `Number(null)` e
/// `Number("")` valem 0, que passaria como "numero valido" e faria todo o
/// painel exibir custo zero enquanto ninguem tivesse salvo a tabela de precos.
function num(raw: string | null, fallback: number): number {
  if (raw === null || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
