"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSuperAdmin } from "@/lib/guards";
import { SETTING_KEYS, setSetting } from "@/lib/settings";

export type PricingState = { error?: string; success?: string };

const schema = z.object({
  inputPerMillion: z.coerce.number().min(0).max(1000),
  outputPerMillion: z.coerce.number().min(0).max(1000),
  transcriptionPerMinute: z.coerce.number().min(0).max(10),
  embeddingPerMillion: z.coerce.number().min(0).max(1000),
  usdToBrl: z.coerce.number().min(0.5).max(50),
});

export async function savePricing(
  _prev: PricingState,
  formData: FormData,
): Promise<PricingState> {
  try {
    await assertSuperAdmin();

    const parsed = schema.safeParse({
      inputPerMillion: formData.get("inputPerMillion"),
      outputPerMillion: formData.get("outputPerMillion"),
      transcriptionPerMinute: formData.get("transcriptionPerMinute"),
      embeddingPerMillion: formData.get("embeddingPerMillion"),
      usdToBrl: formData.get("usdToBrl"),
    });
    if (!parsed.success) return { error: "Valores invalidos. Use ponto como separador decimal." };

    await setSetting(SETTING_KEYS.PRICE_INPUT_PER_MILLION, String(parsed.data.inputPerMillion));
    await setSetting(SETTING_KEYS.PRICE_OUTPUT_PER_MILLION, String(parsed.data.outputPerMillion));
    await setSetting(
      SETTING_KEYS.PRICE_TRANSCRIPTION_PER_MINUTE,
      String(parsed.data.transcriptionPerMinute),
    );
    await setSetting(
      SETTING_KEYS.PRICE_EMBEDDING_PER_MILLION,
      String(parsed.data.embeddingPerMillion),
    );
    await setSetting(SETTING_KEYS.PRICE_USD_TO_BRL, String(parsed.data.usdToBrl));

    revalidatePath("/admin/custos");
    revalidatePath("/admin");
    return { success: "Precos atualizados. O painel ja recalculou os custos." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao salvar." };
  }
}
