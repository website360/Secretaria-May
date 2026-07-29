import type { MessageType } from "@prisma/client";
import { normalizePhone } from "@/lib/utils";
import { request, requiredField, stripTrailingSlash } from "./http";
import { fromBase64 } from "./media";
import {
  ChannelError,
  type ChannelProvider,
  type EvolutionCredentials,
  type InboundMessage,
  type MediaRef,
  type StatusUpdate,
  type WebhookParseResult,
} from "./types";

/// Evolution API v2 (WhatsApp nao-oficial, self-hosted).
/// Docs: https://doc.evolution-api.com
export const evolutionProvider: ChannelProvider = {
  type: "EVOLUTION",
  label: "Evolution API (WhatsApp)",
  supportsQrCode: true,
  credentialFields: [
    {
      key: "baseUrl",
      label: "URL da Evolution",
      placeholder: "https://evolution.suaempresa.com",
      help: "Endereco onde sua Evolution API esta publicada, sem barra no final.",
    },
    {
      key: "apiKey",
      label: "API Key global",
      secret: true,
      help: "Valor de AUTHENTICATION_API_KEY configurado na sua Evolution.",
    },
    {
      key: "instanceName",
      label: "Nome da instancia",
      placeholder: "minha-empresa",
      help: "Instancia que sera criada/usada na Evolution para este numero.",
    },
  ],

  validateCredentials(raw) {
    return {
      baseUrl: stripTrailingSlash(requiredField(raw, "baseUrl", "URL da Evolution")),
      apiKey: requiredField(raw, "apiKey", "API Key global"),
      instanceName: requiredField(raw, "instanceName", "Nome da instancia"),
    } satisfies EvolutionCredentials;
  },

  async send(_channel, credentials, to, payload) {
    const c = credentials as EvolutionCredentials;
    const number = normalizePhone(to);
    const headers = { apikey: c.apiKey };

    if (payload.kind === "text") {
      const res = await request<{ key?: { id?: string } }>(
        `${c.baseUrl}/message/sendText/${encodeURIComponent(c.instanceName)}`,
        { method: "POST", headers, body: { number, text: payload.text } },
      );
      return { externalId: res?.key?.id };
    }

    const res = await request<{ key?: { id?: string } }>(
      `${c.baseUrl}/message/sendMedia/${encodeURIComponent(c.instanceName)}`,
      {
        method: "POST",
        headers,
        body: {
          number,
          mediatype: mediaTypeFromMime(payload.mimeType),
          mimetype: payload.mimeType,
          media: payload.url,
          caption: payload.caption,
          fileName: payload.fileName,
        },
      },
    );
    return { externalId: res?.key?.id };
  },

  parseWebhook(body): WebhookParseResult {
    const event = body as EvolutionWebhook;
    const messages: InboundMessage[] = [];
    const statuses: StatusUpdate[] = [];
    let connection: WebhookParseResult["connection"];

    const name = String(event?.event ?? "").replace(/_/g, ".").toLowerCase();

    if (name === "messages.upsert") {
      // A Evolution manda ora um objeto, ora um array em `data`.
      const items = Array.isArray(event.data) ? event.data : [event.data];
      for (const item of items) {
        const parsed = parseUpsert(item as EvolutionMessage);
        if (parsed) messages.push(parsed);
      }
    }

    if (name === "messages.update") {
      const items = Array.isArray(event.data) ? event.data : [event.data];
      for (const item of items) {
        const upd = item as EvolutionMessage & { status?: string };
        const id = upd?.key?.id;
        const mapped = mapStatus(upd?.status);
        if (id && mapped) statuses.push({ externalId: id, status: mapped });
      }
    }

    if (name === "connection.update") {
      const data = (Array.isArray(event.data) ? event.data[0] : event.data) as {
        state?: string;
        statusReason?: number;
      };
      const state = data?.state;
      if (state === "open") connection = { status: "CONNECTED" };
      else if (state === "close") connection = { status: "DISCONNECTED" };
    }

    return { messages, statuses, connection };
  },

  /// A Evolution nao expoe URL da midia: devolvemos a chave da mensagem e ela
  /// responde com o arquivo ja descriptografado em base64.
  async fetchMedia(_channel, credentials, ref) {
    if (ref.kind !== "evolution") {
      throw new ChannelError("Referencia de midia incompativel com a Evolution.");
    }
    const c = credentials as EvolutionCredentials;

    const res = await request<{ base64?: string; mimetype?: string; fileName?: string }>(
      `${c.baseUrl}/chat/getBase64FromMediaMessage/${encodeURIComponent(c.instanceName)}`,
      {
        method: "POST",
        headers: { apikey: c.apiKey },
        body: { message: { key: ref.messageKey }, convertToMp4: false },
        timeoutMs: 45_000,
      },
    );

    if (!res?.base64) throw new ChannelError("A Evolution nao retornou o arquivo da mensagem.");
    return fromBase64(res.base64, res.mimetype ?? "application/octet-stream", res.fileName);
  },

  async sendTyping(_channel, credentials, to, state) {
    const c = credentials as EvolutionCredentials;
    await request(`${c.baseUrl}/chat/sendPresence/${encodeURIComponent(c.instanceName)}`, {
      method: "POST",
      headers: { apikey: c.apiKey },
      body: {
        number: normalizePhone(to),
        presence: state === "on" ? "composing" : "paused",
        delay: 0,
      },
      timeoutMs: 8000,
    });
  },

  async connect(_channel, credentials) {
    const c = credentials as EvolutionCredentials;
    const headers = { apikey: c.apiKey };

    // A instancia pode ainda nao existir: cria e ignora o conflito.
    try {
      await request(`${c.baseUrl}/instance/create`, {
        method: "POST",
        headers,
        body: {
          instanceName: c.instanceName,
          qrcode: true,
          integration: "WHATSAPP-BAILEYS",
        },
      });
    } catch (err) {
      if (!isAlreadyExists(err)) throw err;
    }

    const res = await request<{ base64?: string; code?: string; pairingCode?: string }>(
      `${c.baseUrl}/instance/connect/${encodeURIComponent(c.instanceName)}`,
      { headers },
    );

    if (res?.base64) {
      const qr = res.base64.startsWith("data:") ? res.base64 : `data:image/png;base64,${res.base64}`;
      return { status: "CONNECTING", qrCode: qr, message: "Leia o QR code no WhatsApp." };
    }
    return { status: "CONNECTING", message: "Aguardando pareamento na Evolution." };
  },

  async checkStatus(_channel, credentials) {
    const c = credentials as EvolutionCredentials;
    const res = await request<{ instance?: { state?: string } }>(
      `${c.baseUrl}/instance/connectionState/${encodeURIComponent(c.instanceName)}`,
      { headers: { apikey: c.apiKey } },
    );
    const state = res?.instance?.state;
    if (state === "open") return { status: "CONNECTED" };
    if (state === "connecting") return { status: "CONNECTING" };
    return { status: "ERROR", message: `Instancia em estado "${state ?? "desconhecido"}".` };
  },

  async disconnect(_channel, credentials) {
    const c = credentials as EvolutionCredentials;
    await request(`${c.baseUrl}/instance/logout/${encodeURIComponent(c.instanceName)}`, {
      method: "DELETE",
      headers: { apikey: c.apiKey },
    });
  },

  async registerWebhook(_channel, credentials, webhookUrl) {
    const c = credentials as EvolutionCredentials;
    await request(`${c.baseUrl}/webhook/set/${encodeURIComponent(c.instanceName)}`, {
      method: "POST",
      headers: { apikey: c.apiKey },
      body: {
        webhook: {
          enabled: true,
          url: webhookUrl,
          webhookByEvents: false,
          webhookBase64: false,
          events: ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE"],
        },
      },
    });
  },
};

// ---------------------------------------------------------------------------

type EvolutionWebhook = {
  event?: string;
  instance?: string;
  data?: unknown;
};

type EvolutionMessage = {
  key?: { remoteJid?: string; fromMe?: boolean; id?: string };
  pushName?: string;
  messageType?: string;
  messageTimestamp?: number | string;
  message?: Record<string, unknown>;
};

function parseUpsert(item: EvolutionMessage): InboundMessage | null {
  const jid = item?.key?.remoteJid;
  if (!jid) return null;
  // Grupos e status nao entram no atendimento um-a-um da secretaria.
  if (jid.endsWith("@g.us") || jid === "status@broadcast" || jid.endsWith("@broadcast")) return null;
  // Eco das nossas proprias mensagens.
  if (item.key?.fromMe) return null;

  const phone = normalizePhone(jid);
  const parsed = extractContent(item.message ?? {});

  // A chave da mensagem e o unico jeito de pedir o arquivo de volta a
  // Evolution, entao ela viaja junto como referencia da midia.
  const mediaRef: MediaRef | undefined =
    parsed.hasMedia && item.key
      ? { kind: "evolution", messageKey: item.key as Record<string, unknown> }
      : undefined;

  return {
    contactExternalId: phone,
    contactPhone: phone,
    contactName: item.pushName || undefined,
    externalId: item.key?.id,
    type: parsed.type,
    content: parsed.content,
    mediaMimeType: parsed.mediaMimeType,
    mediaFileName: parsed.fileName,
    mediaDurationSeconds: parsed.durationSeconds,
    mediaRef,
    timestamp: toDate(item.messageTimestamp),
  };
}

type ParsedContent = {
  type: MessageType;
  content: string;
  mediaMimeType?: string;
  fileName?: string;
  durationSeconds?: number;
  hasMedia?: boolean;
};

function extractContent(message: Record<string, unknown>): ParsedContent {
  const get = <T>(key: string) => message[key] as T | undefined;

  const conversation = get<string>("conversation");
  if (conversation) return { type: "TEXT", content: conversation };

  const extended = get<{ text?: string }>("extendedTextMessage");
  if (extended?.text) return { type: "TEXT", content: extended.text };

  const image = get<{ caption?: string; mimetype?: string }>("imageMessage");
  if (image) {
    return {
      type: "IMAGE",
      content: image.caption || "[imagem recebida]",
      mediaMimeType: image.mimetype,
      hasMedia: true,
    };
  }

  const audio = get<{ mimetype?: string; seconds?: number; ptt?: boolean }>("audioMessage");
  if (audio) {
    return {
      type: "AUDIO",
      content: audio.ptt ? "[mensagem de voz]" : "[audio recebido]",
      mediaMimeType: audio.mimetype,
      durationSeconds: audio.seconds,
      hasMedia: true,
    };
  }

  const video = get<{ caption?: string; mimetype?: string; seconds?: number }>("videoMessage");
  if (video) {
    return {
      type: "VIDEO",
      content: video.caption || "[video recebido]",
      mediaMimeType: video.mimetype,
      durationSeconds: video.seconds,
      hasMedia: true,
    };
  }

  const doc = get<{ fileName?: string; caption?: string; mimetype?: string }>("documentMessage");
  if (doc) {
    return {
      type: "DOCUMENT",
      content: doc.caption || `[documento: ${doc.fileName ?? "arquivo"}]`,
      mediaMimeType: doc.mimetype,
      fileName: doc.fileName,
      hasMedia: true,
    };
  }

  // Documento com legenda vem em um wrapper diferente no Baileys.
  const docCaption = get<{
    message?: { documentMessage?: { fileName?: string; caption?: string; mimetype?: string } };
  }>("documentWithCaptionMessage");
  if (docCaption?.message?.documentMessage) {
    const inner = docCaption.message.documentMessage;
    return {
      type: "DOCUMENT",
      content: inner.caption || `[documento: ${inner.fileName ?? "arquivo"}]`,
      mediaMimeType: inner.mimetype,
      fileName: inner.fileName,
      hasMedia: true,
    };
  }

  if (get("stickerMessage")) return { type: "STICKER", content: "[figurinha]" };

  const location = get<{ degreesLatitude?: number; degreesLongitude?: number }>("locationMessage");
  if (location) {
    return {
      type: "LOCATION",
      content: `[localizacao: ${location.degreesLatitude}, ${location.degreesLongitude}]`,
    };
  }

  if (get("contactMessage") || get("contactsArrayMessage")) {
    return { type: "CONTACT_CARD", content: "[contato compartilhado]" };
  }

  const buttonReply = get<{ selectedButtonId?: string; selectedDisplayText?: string }>(
    "buttonsResponseMessage",
  );
  if (buttonReply?.selectedDisplayText) {
    return { type: "TEXT", content: buttonReply.selectedDisplayText };
  }

  const listReply = get<{ title?: string; singleSelectReply?: { selectedRowId?: string } }>(
    "listResponseMessage",
  );
  if (listReply?.title) return { type: "TEXT", content: listReply.title };

  return { type: "UNKNOWN", content: "[mensagem nao suportada]" };
}

function mediaTypeFromMime(mime?: string): "image" | "video" | "audio" | "document" {
  if (!mime) return "document";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

function mapStatus(status?: string): StatusUpdate["status"] | null {
  switch ((status ?? "").toUpperCase()) {
    case "SERVER_ACK":
    case "PENDING":
      return "SENT";
    case "DELIVERY_ACK":
      return "DELIVERED";
    case "READ":
    case "PLAYED":
      return "READ";
    case "ERROR":
      return "FAILED";
    default:
      return null;
  }
}

function toDate(ts?: number | string): Date | undefined {
  if (ts === undefined || ts === null) return undefined;
  const n = typeof ts === "string" ? Number(ts) : ts;
  if (!Number.isFinite(n)) return undefined;
  // A Evolution manda em segundos.
  return new Date(n > 1e12 ? n : n * 1000);
}

function isAlreadyExists(err: unknown): boolean {
  if (!(err instanceof ChannelError)) return false;
  return /already in use|already exists|409/i.test(err.message);
}
