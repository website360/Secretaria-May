import { SETTING_KEYS, getSetting } from "./settings";

export type LoginMediaType = "gradient" | "image" | "video";

export type LoginBranding = {
  brandName: string;
  mediaType: LoginMediaType;
  /// URL publica da midia, ou null quando o painel usa o gradiente padrao.
  mediaUrl: string | null;
  mediaMime: string | null;
  headline: string;
  headlineAccent: string;
  description: string;
  /// Escurecimento aplicado sobre a midia, de 0 a 90 (%).
  overlay: number;
};

export const DEFAULT_LOGIN_BRANDING: LoginBranding = {
  brandName: "Secretaria IA",
  mediaType: "gradient",
  mediaUrl: null,
  mediaMime: null,
  headline: "Atendimento que nao dorme.",
  headlineAccent: "Conversa que parece humana.",
  description:
    "Sua secretaria de IA atende no WhatsApp e no Instagram, entende audio e imagem, e passa para a sua equipe na hora certa.",
  overlay: 25,
};

/// Le a aparencia da tela de login.
///
/// Roda antes de qualquer autenticacao, entao trata ausencia de configuracao
/// como caso normal — nunca lanca. Um erro aqui deixaria ninguem entrar.
export async function getLoginBranding(): Promise<LoginBranding> {
  try {
    const [name, type, key, mime, headline, accent, description, overlay] = await Promise.all([
      getSetting(SETTING_KEYS.BRAND_NAME),
      getSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_TYPE),
      getSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_KEY),
      getSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_MIME),
      getSetting(SETTING_KEYS.BRAND_LOGIN_HEADLINE),
      getSetting(SETTING_KEYS.BRAND_LOGIN_HEADLINE_ACCENT),
      getSetting(SETTING_KEYS.BRAND_LOGIN_DESCRIPTION),
      getSetting(SETTING_KEYS.BRAND_LOGIN_OVERLAY),
    ]);

    const mediaType: LoginMediaType =
      type === "image" || type === "video" ? type : "gradient";

    // Tipo configurado como imagem/video mas sem arquivo: cai no gradiente em
    // vez de renderizar um painel quebrado.
    const hasFile = Boolean(key);
    const resolvedType: LoginMediaType = hasFile ? mediaType : "gradient";

    return {
      brandName: name || DEFAULT_LOGIN_BRANDING.brandName,
      mediaType: resolvedType,
      // O `v` invalida o cache do navegador quando a midia e trocada.
      mediaUrl: hasFile ? `/api/brand/login-media?v=${shortHash(key!)}` : null,
      mediaMime: mime || null,
      headline: headline || DEFAULT_LOGIN_BRANDING.headline,
      headlineAccent: accent ?? DEFAULT_LOGIN_BRANDING.headlineAccent,
      description: description ?? DEFAULT_LOGIN_BRANDING.description,
      overlay: clampOverlay(overlay),
    };
  } catch (err) {
    console.error("[branding] falha ao ler a aparencia do login", err);
    return DEFAULT_LOGIN_BRANDING;
  }
}

function clampOverlay(raw: string | null): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_LOGIN_BRANDING.overlay;
  return Math.min(90, Math.max(0, Math.round(value)));
}

function shortHash(value: string): string {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}
