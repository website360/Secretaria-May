import { MAX_MEDIA_BYTES } from "@/lib/storage";
import { ChannelError, type FetchedMedia } from "./types";

/// Baixa um arquivo binario de uma URL, com teto de tamanho e timeout.
///
/// O teto e checado duas vezes: primeiro pelo `content-length` anunciado, e
/// depois sobre os bytes realmente recebidos — um servidor pode mentir no
/// cabecalho ou nem enviar um.
export async function downloadBinary(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 30_000,
): Promise<FetchedMedia> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { headers, signal: controller.signal, cache: "no-store" });
    if (!res.ok) {
      throw new ChannelError(`Download da midia respondeu ${res.status}.`);
    }

    const announced = Number(res.headers.get("content-length") ?? "0");
    if (announced > MAX_MEDIA_BYTES) {
      throw new ChannelError(
        `Arquivo de ${Math.round(announced / 1024 / 1024)} MB excede o limite de ${MAX_MEDIA_BYTES / 1024 / 1024} MB.`,
      );
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > MAX_MEDIA_BYTES) {
      throw new ChannelError(
        `Arquivo recebido excede o limite de ${MAX_MEDIA_BYTES / 1024 / 1024} MB.`,
      );
    }
    if (buffer.byteLength === 0) {
      throw new ChannelError("Arquivo de midia veio vazio.");
    }

    return {
      data: buffer,
      mimeType: normalizeMime(res.headers.get("content-type"), url),
      fileName: fileNameFrom(res.headers.get("content-disposition"), url),
    };
  } catch (err) {
    if (err instanceof ChannelError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new ChannelError("Tempo esgotado ao baixar a midia.");
    }
    throw new ChannelError(
      `Falha ao baixar a midia: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

/// Converte base64 (formato que a Evolution devolve) em midia.
export function fromBase64(base64: string, mimeType: string, fileName?: string): FetchedMedia {
  const clean = base64.includes(",") ? base64.slice(base64.indexOf(",") + 1) : base64;
  const data = Buffer.from(clean, "base64");
  if (data.byteLength === 0) throw new ChannelError("Arquivo de midia veio vazio.");
  if (data.byteLength > MAX_MEDIA_BYTES) {
    throw new ChannelError(`Arquivo excede o limite de ${MAX_MEDIA_BYTES / 1024 / 1024} MB.`);
  }
  return { data, mimeType: normalizeMime(mimeType, fileName), fileName };
}

const EXTENSION_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  amr: "audio/amr",
  mp4: "video/mp4",
  pdf: "application/pdf",
  txt: "text/plain",
};

/// Alguns provedores devolvem `application/octet-stream` ou nada. Nesses
/// casos, a extensao da URL e um palpite melhor do que desistir.
function normalizeMime(raw: string | null | undefined, hint?: string): string {
  const value = (raw ?? "").split(";")[0].trim().toLowerCase();
  if (value && value !== "application/octet-stream" && value !== "binary/octet-stream") {
    return value;
  }
  const extension = hint?.split("?")[0].match(/\.([a-z0-9]{1,6})$/i)?.[1]?.toLowerCase();
  if (extension && EXTENSION_MIME[extension]) return EXTENSION_MIME[extension];
  return value || "application/octet-stream";
}

function fileNameFrom(disposition: string | null, url: string): string | undefined {
  const match = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (match) return decodeURIComponent(match[1]);

  try {
    const name = new URL(url).pathname.split("/").pop();
    return name && name.includes(".") ? name : undefined;
  } catch {
    return undefined;
  }
}

/// Classifica a midia para decidir como interpreta-la.
export type MediaKind = "image" | "audio" | "video" | "document" | "other";

export function classifyMedia(mimeType: string): MediaKind {
  const base = mimeType.split(";")[0].trim().toLowerCase();
  if (base.startsWith("image/")) return "image";
  if (base.startsWith("audio/")) return "audio";
  if (base.startsWith("video/")) return "video";
  if (
    base === "application/pdf" ||
    base.startsWith("text/") ||
    base.includes("word") ||
    base.includes("officedocument")
  ) {
    return "document";
  }
  return "other";
}
