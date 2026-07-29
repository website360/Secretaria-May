import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/// Armazenamento das midias recebidas.
///
/// As URLs que os provedores mandam expiram em horas (e as da Meta exigem
/// token), entao baixamos o arquivo e guardamos por nossa conta — senao o
/// historico do atendimento fica cheio de imagem quebrada.
///
/// Implementacao em disco local, adequada para VPS/container com volume. Para
/// trocar por S3/R2, so este arquivo muda: a interface e `put`/`get`/`remove`.

const ROOT = process.env.MEDIA_STORAGE_DIR
  ? path.resolve(process.env.MEDIA_STORAGE_DIR)
  : path.resolve(process.cwd(), "storage", "media");

/// Teto por arquivo. Acima disso nao baixamos: o custo de armazenar e de
/// mandar para a IA nao se paga, e nenhum audio de WhatsApp chega perto.
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

export type StoredMedia = {
  key: string;
  sizeBytes: number;
  mimeType: string;
};

export async function putMedia(
  companyId: string,
  data: Buffer,
  mimeType: string,
  fileName?: string,
): Promise<StoredMedia> {
  const extension = extensionFor(mimeType, fileName);
  // O nome no disco e aleatorio: nome de arquivo vindo do provedor e entrada
  // de usuario e nao pode virar caminho.
  const key = `${sanitizeSegment(companyId)}/${randomUUID()}${extension}`;
  const target = resolveKey(key);

  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);

  return { key, sizeBytes: data.byteLength, mimeType };
}

export async function getMedia(key: string): Promise<Buffer> {
  return readFile(resolveKey(key));
}

export async function removeMedia(key: string): Promise<void> {
  try {
    await unlink(resolveKey(key));
  } catch {
    /* arquivo ja removido */
  }
}

/// Resolve a chave para um caminho absoluto, recusando qualquer coisa que
/// escape do diretorio raiz (`../`, caminho absoluto, etc).
function resolveKey(key: string): string {
  const target = path.resolve(ROOT, key);
  const root = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
  if (!target.startsWith(root)) {
    throw new Error("Chave de midia invalida.");
  }
  return target;
}

function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "");
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "audio/ogg": ".ogg",
  "audio/mpeg": ".mp3",
  "audio/mp4": ".m4a",
  "audio/wav": ".wav",
  "audio/webm": ".webm",
  "audio/amr": ".amr",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
};

function extensionFor(mimeType: string, fileName?: string): string {
  const base = mimeType.split(";")[0].trim().toLowerCase();
  if (EXTENSIONS[base]) return EXTENSIONS[base];

  const fromName = fileName?.match(/(\.[a-z0-9]{1,6})$/i)?.[1];
  return fromName ? fromName.toLowerCase() : ".bin";
}

export function checksum(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex").slice(0, 32);
}
