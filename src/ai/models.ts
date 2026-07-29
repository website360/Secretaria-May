/// Lista de modelos oferecida na tela de configuracao da IA.
///
/// Fica em modulo proprio porque e consumida por um Client Component, e
/// `src/ai/openai.ts` puxa `node:crypto` pela cadeia de settings — o que
/// quebraria o bundle do navegador.
export const AVAILABLE_MODELS = [
  { value: "gpt-4o-mini", label: "GPT-4o mini — rapido e barato (recomendado)" },
  { value: "gpt-4o", label: "GPT-4o — mais capaz, custo maior" },
  { value: "gpt-4.1-mini", label: "GPT-4.1 mini" },
  { value: "gpt-4.1", label: "GPT-4.1" },
] as const;

/// Modelos de transcricao de audio.
export const TRANSCRIPTION_MODELS = [
  { value: "gpt-4o-mini-transcribe", label: "GPT-4o mini transcribe — rapido e barato (recomendado)" },
  { value: "gpt-4o-transcribe", label: "GPT-4o transcribe — mais preciso em audio ruim" },
  { value: "whisper-1", label: "Whisper — o mais barato" },
] as const;

/// Modelos com visao, para interpretar imagens.
/// Precisam obrigatoriamente suportar entrada de imagem.
export const VISION_MODELS = [
  { value: "gpt-4o-mini", label: "GPT-4o mini — da conta de print e foto legivel (recomendado)" },
  { value: "gpt-4o", label: "GPT-4o — melhor em foto ruim e letra manuscrita" },
  { value: "gpt-4.1-mini", label: "GPT-4.1 mini" },
  { value: "gpt-4.1", label: "GPT-4.1" },
] as const;
