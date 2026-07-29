import type { MessageType } from "@prisma/client";
import { normalizePhone } from "@/lib/utils";
import { optionalField, request, requiredField } from "./http";
import { DEFAULT_GRAPH_VERSION, graphUrl, verifyMetaSignature, verifyMetaWebhook } from "./meta-common";
import { downloadBinary } from "./media";
import {
  ChannelError,
  type ChannelProvider,
  type InboundMessage,
  type MediaRef,
  type MetaWhatsappCredentials,
  type StatusUpdate,
  type WebhookParseResult,
} from "./types";

/// WhatsApp Cloud API (oficial da Meta).
/// Docs: https://developers.facebook.com/docs/whatsapp/cloud-api
export const metaWhatsappProvider: ChannelProvider = {
  type: "META_WHATSAPP",
  label: "WhatsApp Oficial (Meta Cloud API)",
  supportsQrCode: false,
  credentialFields: [
    {
      key: "phoneNumberId",
      label: "Phone Number ID",
      help: "Encontrado em WhatsApp > Configuracao da API, no painel de apps da Meta.",
    },
    { key: "wabaId", label: "WhatsApp Business Account ID", optional: true },
    {
      key: "accessToken",
      label: "Access Token permanente",
      secret: true,
      help: "Token de usuario do sistema com as permissoes whatsapp_business_messaging e whatsapp_business_management.",
    },
    {
      key: "verifyToken",
      label: "Verify Token",
      secret: true,
      help: "Voce escolhe este valor e informa o mesmo no cadastro do webhook na Meta.",
    },
    {
      key: "appSecret",
      label: "App Secret",
      secret: true,
      optional: true,
      help: "Recomendado: valida a assinatura de cada webhook recebido.",
    },
    { key: "apiVersion", label: "Versao da Graph API", placeholder: DEFAULT_GRAPH_VERSION, optional: true },
  ],

  validateCredentials(raw) {
    return {
      phoneNumberId: requiredField(raw, "phoneNumberId", "Phone Number ID"),
      wabaId: optionalField(raw, "wabaId"),
      accessToken: requiredField(raw, "accessToken", "Access Token permanente"),
      verifyToken: requiredField(raw, "verifyToken", "Verify Token"),
      appSecret: optionalField(raw, "appSecret"),
      apiVersion: optionalField(raw, "apiVersion") ?? DEFAULT_GRAPH_VERSION,
    } satisfies MetaWhatsappCredentials;
  },

  async send(_channel, credentials, to, payload) {
    const c = credentials as MetaWhatsappCredentials;
    const number = normalizePhone(to);
    const url = graphUrl(c.apiVersion, `${c.phoneNumberId}/messages`);
    const headers = { Authorization: `Bearer ${c.accessToken}` };

    const body: Record<string, unknown> =
      payload.kind === "text"
        ? {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: number,
            type: "text",
            text: { preview_url: true, body: payload.text },
          }
        : buildMediaBody(number, payload);

    const res = await request<{ messages?: Array<{ id?: string }> }>(url, {
      method: "POST",
      headers,
      body,
    });
    return { externalId: res?.messages?.[0]?.id };
  },

  parseWebhook(body): WebhookParseResult {
    const payload = body as MetaWebhookBody;
    const messages: InboundMessage[] = [];
    const statuses: StatusUpdate[] = [];

    for (const entry of payload?.entry ?? []) {
      for (const change of entry?.changes ?? []) {
        if (change?.field !== "messages") continue;
        const value = change.value;
        if (!value) continue;

        const profiles = new Map<string, string>();
        for (const contact of value.contacts ?? []) {
          if (contact?.wa_id) profiles.set(contact.wa_id, contact.profile?.name ?? "");
        }

        for (const msg of value.messages ?? []) {
          const parsed = parseMessage(msg, profiles);
          if (parsed) messages.push(parsed);
        }

        for (const st of value.statuses ?? []) {
          const mapped = mapStatus(st?.status);
          if (st?.id && mapped) {
            statuses.push({
              externalId: st.id,
              status: mapped,
              failureReason: st.errors?.[0]?.title,
            });
          }
        }
      }
    }

    return { messages, statuses };
  },

  verifyWebhook(credentials, params) {
    return verifyMetaWebhook((credentials as MetaWhatsappCredentials).verifyToken, params);
  },

  verifySignature(credentials, rawBody, headers) {
    return verifyMetaSignature((credentials as MetaWhatsappCredentials).appSecret, rawBody, headers);
  },

  /// Na Cloud API a midia vem como id. Sao duas chamadas: uma para descobrir
  /// a URL e outra para baixar — e a URL so aceita download com o Bearer.
  async fetchMedia(_channel, credentials, ref) {
    if (ref.kind !== "meta") {
      throw new ChannelError("Referencia de midia incompativel com a Cloud API.");
    }
    const c = credentials as MetaWhatsappCredentials;
    const auth = { Authorization: `Bearer ${c.accessToken}` };

    const meta = await request<{ url?: string; mime_type?: string; file_size?: number }>(
      graphUrl(c.apiVersion, ref.mediaId),
      { headers: auth },
    );
    if (!meta?.url) throw new ChannelError("A Meta nao retornou a URL da midia.");

    const file = await downloadBinary(meta.url, auth);
    return { ...file, mimeType: meta.mime_type ?? file.mimeType };
  },

  /// A Cloud API marca como lida e sinaliza digitacao no mesmo POST, sempre
  /// amarrado a uma mensagem recebida. Sem esse id, nao ha o que sinalizar.
  async sendTyping(_channel, credentials, _to, state, context) {
    if (state === "off") return; // o indicador expira sozinho apos ~25s
    if (!context?.lastInboundExternalId) return;

    const c = credentials as MetaWhatsappCredentials;
    await request(graphUrl(c.apiVersion, `${c.phoneNumberId}/messages`), {
      method: "POST",
      headers: { Authorization: `Bearer ${c.accessToken}` },
      body: {
        messaging_product: "whatsapp",
        status: "read",
        message_id: context.lastInboundExternalId,
        typing_indicator: { type: "text" },
      },
      timeoutMs: 8000,
    });
  },

  async checkStatus(_channel, credentials) {
    const c = credentials as MetaWhatsappCredentials;
    // Uma leitura simples do numero confirma que o token e o id estao validos.
    const res = await request<{ id?: string; display_phone_number?: string }>(
      `${graphUrl(c.apiVersion, c.phoneNumberId)}?fields=id,display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${c.accessToken}` } },
    );
    if (res?.id) return { status: "CONNECTED", message: res.display_phone_number };
    return { status: "ERROR", message: "Nao foi possivel validar o numero na Meta." };
  },
};

// ---------------------------------------------------------------------------

function buildMediaBody(
  to: string,
  payload: { kind: "media"; url: string; mimeType?: string; caption?: string; fileName?: string },
): Record<string, unknown> {
  const mime = payload.mimeType ?? "";
  const common = { messaging_product: "whatsapp", recipient_type: "individual", to };

  if (mime.startsWith("image/")) {
    return { ...common, type: "image", image: { link: payload.url, caption: payload.caption } };
  }
  if (mime.startsWith("audio/")) {
    return { ...common, type: "audio", audio: { link: payload.url } };
  }
  if (mime.startsWith("video/")) {
    return { ...common, type: "video", video: { link: payload.url, caption: payload.caption } };
  }
  return {
    ...common,
    type: "document",
    document: { link: payload.url, caption: payload.caption, filename: payload.fileName },
  };
}

type MetaWebhookBody = {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string; display_phone_number?: string };
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
        messages?: MetaMessage[];
        statuses?: Array<{
          id?: string;
          status?: string;
          errors?: Array<{ title?: string; message?: string }>;
        }>;
      };
    }>;
  }>;
};

type MetaMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; caption?: string; mime_type?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  video?: { id?: string; caption?: string; mime_type?: string };
  document?: { id?: string; caption?: string; filename?: string; mime_type?: string };
  sticker?: { id?: string; mime_type?: string };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  contacts?: Array<{ name?: { formatted_name?: string } }>;
  button?: { text?: string; payload?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
  };
};

function parseMessage(msg: MetaMessage, profiles: Map<string, string>): InboundMessage | null {
  if (!msg?.from) return null;
  const phone = normalizePhone(msg.from);
  const parsed = extractContent(msg);

  const mediaRef: MediaRef | undefined = parsed.mediaId
    ? { kind: "meta", mediaId: parsed.mediaId }
    : undefined;

  return {
    contactExternalId: phone,
    contactPhone: phone,
    contactName: profiles.get(msg.from) || undefined,
    externalId: msg.id,
    type: parsed.type,
    content: parsed.content,
    mediaMimeType: parsed.mediaMimeType,
    mediaFileName: parsed.fileName,
    mediaRef,
    timestamp: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : undefined,
  };
}

type ParsedContent = {
  type: MessageType;
  content: string;
  mediaMimeType?: string;
  mediaId?: string;
  fileName?: string;
};

function extractContent(msg: MetaMessage): ParsedContent {
  switch (msg.type) {
    case "text":
      return { type: "TEXT", content: msg.text?.body ?? "" };
    case "image":
      return {
        type: "IMAGE",
        content: msg.image?.caption || "[imagem recebida]",
        mediaMimeType: msg.image?.mime_type,
        mediaId: msg.image?.id,
      };
    case "audio":
      return {
        type: "AUDIO",
        content: msg.audio?.voice ? "[mensagem de voz]" : "[audio recebido]",
        mediaMimeType: msg.audio?.mime_type,
        mediaId: msg.audio?.id,
      };
    case "video":
      return {
        type: "VIDEO",
        content: msg.video?.caption || "[video recebido]",
        mediaMimeType: msg.video?.mime_type,
        mediaId: msg.video?.id,
      };
    case "document":
      return {
        type: "DOCUMENT",
        content: msg.document?.caption || `[documento: ${msg.document?.filename ?? "arquivo"}]`,
        mediaMimeType: msg.document?.mime_type,
        mediaId: msg.document?.id,
        fileName: msg.document?.filename,
      };
    case "sticker":
      return {
        type: "STICKER",
        content: "[figurinha]",
        mediaMimeType: msg.sticker?.mime_type,
        mediaId: msg.sticker?.id,
      };
    case "location":
      return {
        type: "LOCATION",
        content: `[localizacao: ${msg.location?.name ?? `${msg.location?.latitude}, ${msg.location?.longitude}`}]`,
      };
    case "contacts":
      return {
        type: "CONTACT_CARD",
        content: `[contato: ${msg.contacts?.[0]?.name?.formatted_name ?? ""}]`,
      };
    case "button":
      return { type: "TEXT", content: msg.button?.text ?? "" };
    case "interactive":
      return {
        type: "TEXT",
        content: msg.interactive?.button_reply?.title ?? msg.interactive?.list_reply?.title ?? "",
      };
    default:
      return { type: "UNKNOWN", content: "[mensagem nao suportada]" };
  }
}

function mapStatus(status?: string): StatusUpdate["status"] | null {
  switch ((status ?? "").toLowerCase()) {
    case "sent":
      return "SENT";
    case "delivered":
      return "DELIVERED";
    case "read":
      return "READ";
    case "failed":
      return "FAILED";
    default:
      return null;
  }
}
