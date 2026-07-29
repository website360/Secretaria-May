import crypto from "node:crypto";

export const DEFAULT_GRAPH_VERSION = "v21.0";

export function graphUrl(apiVersion: string | undefined, path: string): string {
  return `https://graph.facebook.com/${apiVersion || DEFAULT_GRAPH_VERSION}/${path.replace(/^\/+/, "")}`;
}

/// Handshake que a Meta faz no cadastro do webhook:
/// GET ?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
export function verifyMetaWebhook(verifyToken: string, params: URLSearchParams): string | null {
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (mode === "subscribe" && token && verifyToken && safeEqual(token, verifyToken)) {
    return challenge ?? "";
  }
  return null;
}

/// Valida X-Hub-Signature-256. Sem appSecret cadastrado nao ha o que validar,
/// entao devolvemos true e a protecao fica por conta do webhookToken da URL.
export function verifyMetaSignature(
  appSecret: string | undefined,
  rawBody: string,
  headers: Headers,
): boolean {
  if (!appSecret) return true;
  const header = headers.get("x-hub-signature-256");
  if (!header) return false;
  const expected =
    "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return safeEqual(header, expected);
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
