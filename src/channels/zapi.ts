import type { MessageType } from "@prisma/client";
import { normalizePhone } from "@/lib/utils";
import { optionalField, request, requiredField } from "./http";
import {
  type ChannelProvider,
  type InboundMessage,
  type StatusUpdate,
  type WebhookParseResult,
  type ZapiCredentials,
} from "./types";

const ZAPI_BASE = "https://api.z-api.io";

/// Z-API (WhatsApp nao-oficial em SaaS).
/// Docs: https://developer.z-api.io
export const zapiProvider: ChannelProvider = {
  type: "ZAPI",
  label: "Z-API (WhatsApp)",
  supportsQrCode: true,
  credentialFields: [
    {
      key: "instanceId",
      label: "ID da instancia",
      help: "Encontrado no painel da Z-API, na instancia que voce criou.",
    },
    { key: "instanceToken", label: "Token da instancia", secret: true },
    {
      key: "clientToken",
      label: "Client-Token da conta",
      secret: true,
      optional: true,
      help: "Token de seguranca da conta. Obrigatorio se voce ativou a protecao no painel.",
    },
  ],

  validateCredentials(raw) {
    return {
      instanceId: requiredField(raw, "instanceId", "ID da instancia"),
      instanceToken: requiredField(raw, "instanceToken", "Token da instancia"),
      clientToken: optionalField(raw, "clientToken"),
    } satisfies ZapiCredentials;
  },

  async send(_channel, credentials, to, payload) {
    const c = credentials as ZapiCredentials;
    const phone = normalizePhone(to);

    if (payload.kind === "text") {
      const res = await request<{ messageId?: string; id?: string }>(
        `${base(c)}/send-text`,
        { method: "POST", headers: headers(c), body: { phone, message: payload.text } },
      );
      return { externalId: res?.messageId ?? res?.id };
    }

    const kind = mediaKind(payload.mimeType);
    const body: Record<string, unknown> = { phone };
    let path: string;

    switch (kind) {
      case "image":
        path = "send-image";
        body.image = payload.url;
        body.caption = payload.caption;
        break;
      case "audio":
        path = "send-audio";
        body.audio = payload.url;
        break;
      case "video":
        path = "send-video";
        body.video = payload.url;
        body.caption = payload.caption;
        break;
      default: {
        // A Z-API exige a extensao do arquivo no proprio path.
        const ext = fileExtension(payload.fileName, payload.url) || "pdf";
        path = `send-document/${ext}`;
        body.document = payload.url;
        body.fileName = payload.fileName;
        body.caption = payload.caption;
      }
    }

    const res = await request<{ messageId?: string; id?: string }>(`${base(c)}/${path}`, {
      method: "POST",
      headers: headers(c),
      body,
    });
    return { externalId: res?.messageId ?? res?.id };
  },

  parseWebhook(body): WebhookParseResult {
    const event = body as ZapiWebhook;
    const messages: InboundMessage[] = [];
    const statuses: StatusUpdate[] = [];
    let connection: WebhookParseResult["connection"];

    switch (event?.type) {
      case "ReceivedCallback": {
        const parsed = parseReceived(event);
        if (parsed) messages.push(parsed);
        break;
      }
      case "MessageStatusCallback": {
        const mapped = mapStatus(event.status);
        for (const id of event.ids ?? []) {
          if (mapped) statuses.push({ externalId: id, status: mapped });
        }
        break;
      }
      case "ConnectedCallback":
        connection = { status: "CONNECTED", externalId: normalizePhone(event.connectedPhone ?? "") };
        break;
      case "DisconnectedCallback":
        connection = { status: "DISCONNECTED" };
        break;
      default:
        break;
    }

    return { messages, statuses, connection };
  },

  async connect(_channel, credentials) {
    const c = credentials as ZapiCredentials;
    const status = await request<{ connected?: boolean }>(`${base(c)}/status`, {
      headers: headers(c),
    });
    if (status?.connected) return { status: "CONNECTED" };

    const qr = await request<{ value?: string }>(`${base(c)}/qr-code/image`, {
      headers: headers(c),
    });
    if (qr?.value) {
      const value = qr.value.startsWith("data:") ? qr.value : `data:image/png;base64,${qr.value}`;
      return { status: "CONNECTING", qrCode: value, message: "Leia o QR code no WhatsApp." };
    }
    return { status: "CONNECTING", message: "Aguardando pareamento na Z-API." };
  },

  async checkStatus(_channel, credentials) {
    const c = credentials as ZapiCredentials;
    const res = await request<{ connected?: boolean; error?: string; smartphoneConnected?: boolean }>(
      `${base(c)}/status`,
      { headers: headers(c) },
    );
    if (res?.connected) return { status: "CONNECTED" };
    if (res?.error) return { status: "ERROR", message: res.error };
    return { status: "CONNECTING", message: "Instancia ainda nao pareada." };
  },

  async disconnect(_channel, credentials) {
    const c = credentials as ZapiCredentials;
    await request(`${base(c)}/disconnect`, { headers: headers(c) });
  },

  async registerWebhook(_channel, credentials, webhookUrl) {
    const c = credentials as ZapiCredentials;
    // A Z-API tem um endpoint por tipo de evento; todos apontam para a mesma URL.
    const endpoints = [
      "update-webhook-received",
      "update-webhook-message-status",
      "update-webhook-connected",
      "update-webhook-disconnected",
    ];
    for (const endpoint of endpoints) {
      await request(`${base(c)}/${endpoint}`, {
        method: "PUT",
        headers: headers(c),
        body: { value: webhookUrl },
      });
    }
  },
};

// ---------------------------------------------------------------------------

function base(c: ZapiCredentials): string {
  return `${ZAPI_BASE}/instances/${encodeURIComponent(c.instanceId)}/token/${encodeURIComponent(c.instanceToken)}`;
}

function headers(c: ZapiCredentials): Record<string, string> {
  return c.clientToken ? { "Client-Token": c.clientToken } : {};
}

type ZapiWebhook = {
  type?: string;
  instanceId?: string;
  messageId?: string;
  phone?: string;
  connectedPhone?: string;
  fromMe?: boolean;
  isGroup?: boolean;
  isNewsletter?: boolean;
  isStatusReply?: boolean;
  momment?: number;
  status?: string;
  ids?: string[];
  chatName?: string;
  senderName?: string;
  senderPhoto?: string;
  photo?: string;
  text?: { message?: string };
  image?: { imageUrl?: string; caption?: string; mimeType?: string };
  audio?: { audioUrl?: string; mimeType?: string; seconds?: number; ptt?: boolean };
  video?: { videoUrl?: string; caption?: string; mimeType?: string; seconds?: number };
  document?: { documentUrl?: string; mimeType?: string; fileName?: string; caption?: string };
  sticker?: { stickerUrl?: string };
  location?: { latitude?: number; longitude?: number; address?: string };
  contact?: { displayName?: string };
  buttonsResponseMessage?: { message?: string };
  listResponseMessage?: { title?: string; message?: string };
};

function parseReceived(event: ZapiWebhook): InboundMessage | null {
  if (event.fromMe) return null;
  if (event.isGroup || event.isNewsletter || event.isStatusReply) return null;
  if (!event.phone) return null;

  const phone = normalizePhone(event.phone);
  const parsed = extractContent(event);

  return {
    contactExternalId: phone,
    contactPhone: phone,
    contactName: event.senderName || event.chatName || undefined,
    contactAvatarUrl: event.senderPhoto || event.photo || undefined,
    externalId: event.messageId,
    type: parsed.type,
    content: parsed.content,
    mediaUrl: parsed.mediaUrl,
    mediaMimeType: parsed.mediaMimeType,
    mediaFileName: parsed.fileName,
    mediaDurationSeconds: parsed.durationSeconds,
    // A Z-API entrega URL publica temporaria; o download generico da conta.
    mediaRef: parsed.mediaUrl ? { kind: "url", url: parsed.mediaUrl } : undefined,
    timestamp: event.momment ? new Date(event.momment) : undefined,
  };
}

type ParsedContent = {
  type: MessageType;
  content: string;
  mediaUrl?: string;
  mediaMimeType?: string;
  fileName?: string;
  durationSeconds?: number;
};

function extractContent(e: ZapiWebhook): ParsedContent {
  if (e.text?.message) return { type: "TEXT", content: e.text.message };
  if (e.buttonsResponseMessage?.message) {
    return { type: "TEXT", content: e.buttonsResponseMessage.message };
  }
  if (e.listResponseMessage?.title || e.listResponseMessage?.message) {
    return {
      type: "TEXT",
      content: e.listResponseMessage.title || e.listResponseMessage.message || "",
    };
  }
  if (e.image) {
    return {
      type: "IMAGE",
      content: e.image.caption || "[imagem recebida]",
      mediaUrl: e.image.imageUrl,
      mediaMimeType: e.image.mimeType,
    };
  }
  if (e.audio) {
    return {
      type: "AUDIO",
      content: e.audio.ptt ? "[mensagem de voz]" : "[audio recebido]",
      mediaUrl: e.audio.audioUrl,
      mediaMimeType: e.audio.mimeType,
      durationSeconds: e.audio.seconds,
    };
  }
  if (e.video) {
    return {
      type: "VIDEO",
      content: e.video.caption || "[video recebido]",
      mediaUrl: e.video.videoUrl,
      mediaMimeType: e.video.mimeType,
      durationSeconds: e.video.seconds,
    };
  }
  if (e.document) {
    return {
      type: "DOCUMENT",
      content: e.document.caption || `[documento: ${e.document.fileName ?? "arquivo"}]`,
      mediaUrl: e.document.documentUrl,
      mediaMimeType: e.document.mimeType,
      fileName: e.document.fileName,
    };
  }
  if (e.sticker) {
    return { type: "STICKER", content: "[figurinha]", mediaUrl: e.sticker.stickerUrl };
  }
  if (e.location) {
    return {
      type: "LOCATION",
      content: `[localizacao: ${e.location.address ?? `${e.location.latitude}, ${e.location.longitude}`}]`,
    };
  }
  if (e.contact) {
    return { type: "CONTACT_CARD", content: `[contato: ${e.contact.displayName ?? ""}]` };
  }
  return { type: "UNKNOWN", content: "[mensagem nao suportada]" };
}

function mediaKind(mime?: string): "image" | "video" | "audio" | "document" {
  if (!mime) return "document";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

function fileExtension(fileName?: string, url?: string): string | null {
  const source = fileName || url || "";
  const match = source.split("?")[0].match(/\.([a-z0-9]{1,6})$/i);
  return match ? match[1].toLowerCase() : null;
}

function mapStatus(status?: string): StatusUpdate["status"] | null {
  switch ((status ?? "").toUpperCase()) {
    case "SENT":
      return "SENT";
    case "RECEIVED":
      return "DELIVERED";
    case "READ":
    case "PLAYED":
      return "READ";
    default:
      return null;
  }
}
