import zlib from "node:zlib";
import { toFile } from "openai";
import type { AiAgent } from "@prisma/client";
import type { MediaKind } from "@/channels/media";
import { openaiClient } from "./openai";

export type Understanding = {
  /// Texto que representa a midia para a IA e para o atendente humano.
  transcript: string;
  tokensIn: number;
  tokensOut: number;
};

/// Teto de tamanho aceito pela API de transcricao da OpenAI.
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
/// Imagens muito grandes so encarecem a chamada sem melhorar a leitura.
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/// Transcreve uma mensagem de voz (ou o audio de um video).
///
/// O cliente que manda audio espera ser entendido na hora — nao receber
/// "nao consigo ouvir audios". Isso e o que sustenta a promessa de atender
/// independente de como a pessoa se comunica.
export async function transcribeAudio(
  data: Buffer,
  mimeType: string,
  agent: Pick<AiAgent, "transcriptionModel">,
): Promise<Understanding> {
  if (data.byteLength > MAX_AUDIO_BYTES) {
    throw new Error("Audio maior que o limite de 25 MB da transcricao.");
  }

  const { client } = await openaiClient();
  const file = await toFile(data, `audio${extensionFor(mimeType)}`, { type: mimeType });

  const result = await client.audio.transcriptions.create({
    file,
    model: agent.transcriptionModel || "gpt-4o-mini-transcribe",
    language: "pt",
    // Ancora o vocabulario no contexto de atendimento brasileiro; reduz erro
    // em nomes de produto, "boleto", "Pix", horarios etc.
    prompt:
      "Transcricao de uma mensagem de voz enviada por um cliente para o atendimento de uma empresa brasileira.",
  });

  const text = result.text?.trim() ?? "";
  if (!text) throw new Error("A transcricao voltou vazia.");

  return { transcript: text, tokensIn: 0, tokensOut: 0 };
}

/// Le uma imagem: descreve o que aparece e transcreve todo texto visivel.
///
/// Na pratica o cliente manda print de comprovante, foto de produto, print de
/// erro ou documento fotografado. Por isso o OCR importa tanto quanto a
/// descricao — muitas vezes a resposta esta escrita na imagem.
export async function describeImage(
  data: Buffer,
  mimeType: string,
  agent: Pick<AiAgent, "visionModel">,
  businessContext?: string | null,
  caption?: string,
): Promise<Understanding> {
  if (data.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Imagem maior que o limite de 15 MB.");
  }

  const { client } = await openaiClient();
  const dataUrl = `data:${mimeType};base64,${data.toString("base64")}`;

  const instructions = [
    "Voce analisa imagens que clientes enviam para o atendimento de uma empresa.",
    businessContext?.trim() ? `Contexto do negocio: ${businessContext.trim()}` : null,
    "",
    "Descreva a imagem de forma util para quem vai responder ao cliente:",
    "1. O que a imagem mostra, em uma ou duas frases.",
    "2. TODO texto legivel na imagem, transcrito literalmente (valores, datas, codigos, nomes, numeros de pedido).",
    "3. O que o cliente provavelmente quer com isso.",
    "",
    "Seja factual. Nao invente o que nao da para ler. Se a imagem estiver ilegivel ou cortada, diga isso.",
    "Responda em portugues do Brasil, em no maximo 8 linhas, sem markdown.",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const completion = await client.chat.completions.create({
    model: agent.visionModel || "gpt-4o-mini",
    temperature: 0.2,
    max_tokens: 500,
    messages: [
      { role: "system", content: instructions },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: caption?.trim()
              ? `O cliente enviou esta imagem com a legenda: "${caption.trim()}"`
              : "O cliente enviou esta imagem sem legenda.",
          },
          { type: "image_url", image_url: { url: dataUrl, detail: "auto" } },
        ],
      },
    ],
  });

  const text = completion.choices[0]?.message?.content?.trim() ?? "";
  if (!text) throw new Error("A leitura da imagem voltou vazia.");

  return {
    transcript: text,
    tokensIn: completion.usage?.prompt_tokens ?? 0,
    tokensOut: completion.usage?.completion_tokens ?? 0,
  };
}

/// Extrai o texto de um documento.
///
/// Cobre PDF com camada de texto e arquivos de texto puro. PDF digitalizado
/// (so imagem) nao tem texto a extrair — nesse caso avisamos, e a IA sabe que
/// precisa pedir o conteudo por outro meio ou transferir.
export async function extractDocumentText(
  data: Buffer,
  mimeType: string,
  fileName?: string,
): Promise<Understanding> {
  const base = mimeType.split(";")[0].trim().toLowerCase();

  if (base.startsWith("text/") || base === "application/json") {
    const text = data.toString("utf8").trim();
    if (!text) throw new Error("Arquivo de texto vazio.");
    return { transcript: clip(text), tokensIn: 0, tokensOut: 0 };
  }

  if (base === "application/pdf") {
    const text = extractPdfText(data);
    if (!text) {
      throw new Error(
        "PDF sem camada de texto (provavelmente digitalizado). Nao foi possivel extrair o conteudo.",
      );
    }
    return { transcript: clip(text), tokensIn: 0, tokensOut: 0 };
  }

  throw new Error(`Nao sei ler arquivos do tipo ${base}${fileName ? ` (${fileName})` : ""}.`);
}

const MAX_DOCUMENT_CHARS = 12_000;

function clip(text: string): string {
  const clean = text
    // Bytes de controle sujam o prompt e nao acrescentam nada.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (clean.length <= MAX_DOCUMENT_CHARS) return clean;
  return `${clean.slice(0, MAX_DOCUMENT_CHARS)}\n\n[...documento truncado...]`;
}

/// Extrator de PDF minimalista: percorre os streams de conteudo e junta o
/// texto dos operadores de escrita.
///
/// Evita uma dependencia nativa para o caso comum (comprovante, orcamento,
/// contrato gerado por sistema). PDF com fonte em codificacao exotica ou
/// digitalizado nao sai daqui — e por isso o chamador trata o resultado vazio
/// como "nao consegui ler" em vez de assumir documento em branco.
function extractPdfText(data: Buffer): string {
  const raw = data.toString("latin1");
  const chunks: string[] = [];

  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamPattern.exec(raw)) !== null) {
    const body = Buffer.from(match[1], "latin1");
    let content: string;

    try {
      // A maioria dos PDFs usa FlateDecode; o resto tentamos como texto cru.
      content = zlib.inflateSync(body).toString("latin1");
    } catch {
      content = match[1];
    }

    const text = collectTextOperators(content);
    if (text) chunks.push(text);
  }

  return chunks.join("\n").trim();
}

function collectTextOperators(content: string): string {
  const out: string[] = [];

  // Casa strings entre parenteses e os operadores que quebram linha.
  const pattern = /\((?:\\.|[^\\()])*\)|\bTD\b|\bTd\b|\bT\*/g;
  let match: RegExpExecArray | null;
  let line: string[] = [];

  while ((match = pattern.exec(content)) !== null) {
    const token = match[0];
    if (token.startsWith("(")) {
      line.push(unescapePdfString(token.slice(1, -1)));
    } else if (line.length > 0) {
      out.push(line.join(""));
      line = [];
    }
  }
  if (line.length > 0) out.push(line.join(""));

  return out
    .map((entry) => entry.trim())
    .filter(Boolean)
    .join("\n");
}

function unescapePdfString(value: string): string {
  return value
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\([()\\])/g, "$1")
    .replace(/\\([0-7]{1,3})/g, (_, octal: string) => String.fromCharCode(parseInt(octal, 8)));
}

/// A API de transcricao decide o decoder pela extensao do arquivo enviado,
/// entao o nome precisa bater com o mime real.
function extensionFor(mimeType: string): string {
  const base = mimeType.split(";")[0].trim().toLowerCase();
  const map: Record<string, string> = {
    "audio/ogg": ".ogg",
    "audio/opus": ".ogg",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/mp4": ".m4a",
    "audio/m4a": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/webm": ".webm",
    "audio/flac": ".flac",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/mpeg": ".mpeg",
  };
  return map[base] ?? ".ogg";
}

/// Rotulo curto do que foi interpretado, para o log e para a UI.
export function describeKind(kind: MediaKind): string {
  switch (kind) {
    case "audio":
      return "audio";
    case "image":
      return "imagem";
    case "video":
      return "video";
    case "document":
      return "documento";
    default:
      return "arquivo";
  }
}
