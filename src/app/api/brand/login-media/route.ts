import { SETTING_KEYS, getSetting } from "@/lib/settings";
import { getMedia } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/// Serve a imagem ou o video do painel de login.
///
/// Esta rota e **publica** de proposito: ela e consumida pela tela de login,
/// antes de existir qualquer sessao. Por isso so entrega o arquivo apontado
/// pela configuracao de marca — a chave nunca vem da URL, o que impede usar
/// este endpoint para ler midia de atendimento de qualquer empresa.
export async function GET(request: Request) {
  const [key, mime] = await Promise.all([
    getSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_KEY),
    getSetting(SETTING_KEYS.BRAND_LOGIN_MEDIA_MIME),
  ]);

  if (!key) return new Response("not found", { status: 404 });

  let data: Buffer;
  try {
    data = await getMedia(key);
  } catch {
    return new Response("not found", { status: 404 });
  }

  const contentType = mime || "application/octet-stream";
  const range = request.headers.get("range");

  // Video em background precisa aceitar Range, senao alguns navegadores nao
  // iniciam a reproducao.
  if (range && contentType.startsWith("video/")) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    const start = match?.[1] ? Number(match[1]) : 0;
    const end = match?.[2] ? Number(match[2]) : data.byteLength - 1;

    if (start >= data.byteLength || end >= data.byteLength || start > end) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${data.byteLength}` },
      });
    }

    const chunk = data.subarray(start, end + 1);
    return new Response(new Uint8Array(chunk), {
      status: 206,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(chunk.byteLength),
        "Content-Range": `bytes ${start}-${end}/${data.byteLength}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(data.byteLength),
      "Accept-Ranges": "bytes",
      // A URL carrega um sufixo de versao, entao o cache longo e seguro:
      // trocar a midia muda a URL.
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
