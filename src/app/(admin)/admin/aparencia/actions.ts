"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSuperAdmin } from "@/lib/guards";
import { SETTING_KEYS, deleteSetting, getSetting, setSetting } from "@/lib/settings";
import { putMedia, removeMedia } from "@/lib/storage";

export type BrandingState = { error?: string; success?: string };

/// Teto do arquivo do painel de login. Um video de fundo bem exportado fica
/// bem abaixo disso; acima, o login demora a pintar e a experiencia piora.
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const VIDEO_TYPES = ["video/mp4", "video/webm"];

const textSchema = z.object({
  brandName: z.string().trim().min(1, "Informe o nome da marca.").max(60),
  headline: z.string().trim().max(120),
  headlineAccent: z.string().trim().max(120),
  description: z.string().trim().max(400),
  overlay: z.coerce.number().int().min(0).max(90),
  mediaType: z.enum(["gradient", "image", "video"]),
});

export async function saveLoginBranding(
  _prev: BrandingState,
  formData: FormData,
): Promise<BrandingState> {
  try {
    await assertSuperAdmin();

    const parsed = textSchema.safeParse({
      brandName: formData.get("brandName"),
      headline: formData.get("headline"),
      headlineAccent: formData.get("headlineAccent"),
      description: formData.get("description"),
      overlay: formData.get("overlay"),
      mediaType: formData.get("mediaType"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    const file = formData.get("media");
    const hasUpload = file instanceof File && file.size > 0;

    let mediaType = parsed.data.mediaType;

    if (hasUpload) {
      const validation = validateUpload(file);
      if (validation.error) return { error: validation.error };

      const buffer = Buffer.from(await file.arrayBuffer());
      const stored = await putMedia("brand", buffer, file.type, file.name);

      // Troca o arquivo e so entao remove o anterior, para nao ficar um
      // intervalo em que o login aponta para nada.
      const previous = await getSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_KEY);
      await setSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_KEY, stored.key);
      await setSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_MIME, file.type);
      if (previous && previous !== stored.key) await removeMedia(previous);

      // O tipo segue o arquivo enviado: enviar um mp4 e deixar marcado como
      // imagem so produziria um painel quebrado.
      mediaType = validation.kind!;
    }

    await setSetting(SETTING_KEYS.BRAND_NAME, parsed.data.brandName);
    await setSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_TYPE, mediaType);
    await setSetting(SETTING_KEYS.BRAND_LOGIN_HEADLINE, parsed.data.headline);
    await setSetting(SETTING_KEYS.BRAND_LOGIN_HEADLINE_ACCENT, parsed.data.headlineAccent);
    await setSetting(SETTING_KEYS.BRAND_LOGIN_DESCRIPTION, parsed.data.description);
    await setSetting(SETTING_KEYS.BRAND_LOGIN_OVERLAY, String(parsed.data.overlay));

    revalidatePath("/admin/aparencia");
    revalidatePath("/login");
    revalidatePath("/registrar");

    return {
      success: hasUpload
        ? "Aparencia salva. O arquivo ja esta no ar na tela de login."
        : "Aparencia salva.",
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao salvar." };
  }
}

export async function removeLoginMedia(): Promise<BrandingState> {
  try {
    await assertSuperAdmin();

    const key = await getSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_KEY);
    if (key) await removeMedia(key);

    await deleteSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_KEY);
    await deleteSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_MIME);
    await setSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_TYPE, "gradient");

    revalidatePath("/admin/aparencia");
    revalidatePath("/login");
    revalidatePath("/registrar");

    return { success: "Arquivo removido. O login voltou ao fundo padrao." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}

function validateUpload(file: File): { error?: string; kind?: "image" | "video" } {
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      error: `O arquivo tem ${(file.size / 1024 / 1024).toFixed(1)} MB e o limite e ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
    };
  }
  if (IMAGE_TYPES.includes(file.type)) return { kind: "image" };
  if (VIDEO_TYPES.includes(file.type)) return { kind: "video" };

  return {
    error: `Formato "${file.type || "desconhecido"}" nao suportado. Use JPG, PNG, WebP, AVIF, MP4 ou WebM.`,
  };
}
