/// Calculo e formatacao de custo. Modulo puro de proposito: e consumido pelo
/// simulador, que roda no navegador. Ler a configuracao salva exige acesso ao
/// banco e fica em `cost-settings.ts` — misturar os dois quebraria o bundle
/// do cliente ao arrastar `node:crypto` junto.

/// Precos da OpenAI, em dolar. Ficam configuraveis porque mudam com o tempo e
/// dependem do modelo escolhido — chumbar numero no codigo garantiria que o
/// painel mostrasse custo errado alguns meses depois.
export type PricingConfig = {
  /// USD por 1 milhao de tokens de entrada.
  inputPerMillion: number;
  /// USD por 1 milhao de tokens de saida.
  outputPerMillion: number;
  /// USD por minuto de audio transcrito.
  transcriptionPerMinute: number;
  /// USD por 1 milhao de tokens de embedding (indexacao do treinamento).
  embeddingPerMillion: number;
  /// Cotacao usada para converter em real no painel.
  usdToBrl: number;
};

/// Valores de partida, alinhados aos modelos padrao do sistema
/// (gpt-4o-mini, gpt-4o-mini-transcribe, text-embedding-3-small).
/// CONFIRA em https://openai.com/api/pricing e ajuste em /admin/custos.
export const DEFAULT_PRICING: PricingConfig = {
  inputPerMillion: 0.15,
  outputPerMillion: 0.6,
  transcriptionPerMinute: 0.003,
  embeddingPerMillion: 0.02,
  usdToBrl: 5.4,
};

export type UsageForCost = {
  aiTokensIn: number;
  aiTokensOut: number;
  audioSeconds: number;
};

export type CostBreakdown = {
  inputUsd: number;
  outputUsd: number;
  transcriptionUsd: number;
  totalUsd: number;
  totalBrl: number;
};

/// Converte consumo medido em custo. Nao estima nada: opera sobre os
/// contadores que o proprio sistema gravou ao atender.
export function computeCost(usage: UsageForCost, pricing: PricingConfig): CostBreakdown {
  const inputUsd = (usage.aiTokensIn / 1_000_000) * pricing.inputPerMillion;
  const outputUsd = (usage.aiTokensOut / 1_000_000) * pricing.outputPerMillion;
  const transcriptionUsd = (usage.audioSeconds / 60) * pricing.transcriptionPerMinute;
  const totalUsd = inputUsd + outputUsd + transcriptionUsd;

  return {
    inputUsd,
    outputUsd,
    transcriptionUsd,
    totalUsd,
    totalBrl: totalUsd * pricing.usdToBrl,
  };
}

export function formatUsd(value: number): string {
  if (value === 0) return "US$ 0,00";
  if (value < 0.01) return `US$ ${value.toFixed(4)}`;
  return `US$ ${value.toFixed(2)}`;
}

export function formatBrl(value: number): string {
  if (value > 0 && value < 0.01) return `R$ ${value.toFixed(4)}`;
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
