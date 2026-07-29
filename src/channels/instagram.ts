import type { MessageType } from "@prisma/client";
import { optionalField, request, requiredField } from "./http";
import { DEFAULT_GRAPH_VERSION, graphUrl, verifyMetaSignature, verifyMetaWebhook } from "./meta-common";
import {
  type ChannelProvider,
  type InboundMessage,
  type InstagramCredentials,
  type WebhookParseResult,
} from "./types";

/// Instagram Direct via Messaging API da Meta.
/// Docs: https://developers.facebook.com/docs/messenger-platform/instagram
export const instagramProvider: ChannelProvider = {
  type: "INSTAGRAM",
  label: "Instagram Direct",
  supportsQrCode: false,
  credentialFields: [
    {
      key: "igBusinessId",
      label: "Instagram Business ID",
      help: "ID da conta profissional do Instagram vinculada a uma pagina do Facebook.",
    },
    { key: "pageId", label: "Page ID", optional: true, help: "Pagina do Facebook vinculada." },
    {
      key: "accessToken",
      label: "Page Access Token",
      secret: true,
      help: "Token da pagina com as permissoes instagram_manage_messages e pages_messaging.",
    },
    {
      key: "verifyToken",
      label: "Verify Token",
      secret: true,
      help: "Voce escolhe este valor e informa o mesmo no cadastro do webhook na Meta.",
    },
    { key: "appSecret", label: "App Secret", secret: true, optional: true },
    { key: "apiVersion", label: "Versao da Graph API", placeholder: DEFAULT_GRAPH_VERSION, optional: true },
  ],

  validateCredentials(raw) {
    return {
      igBusinessId: requiredField(raw, "igBusinessId", "Instagram Business ID"),
      pageId: optionalField(raw, "pageId"),
      accessToken: requiredField(raw, "accessToken", "Page Access Token"),
      verifyToken: requiredField(raw, "verifyToken", "Verify Token"),
      appSecret: optionalField(raw, "appSecret"),
      apiVersion: optionalField(raw, "apiVersion") ?? DEFAULT_GRAPH_VERSION,
    } satisfies InstagramCredentials;
  },

  async send(_channel, credentials, to, payload) {
    const c = credentials as InstagramCredentials;
    const url = graphUrl(c.apiVersion, `${c.igBusinessId}/messages`);
    const headers = { Authorization: `Bearer ${c.accessToken}` };

    const message =
      payload.kind === "text"
        ? { text: payload.text }
        : {
            attachment: {
              type: attachmentType(payload.mimeType),
              payload: { url: payload.url, is_reusable: true },
            },
          };

    const res = await request<{ message_id?: string }>(url, {
      method: "POST",
      headers,
      body: { recipient: { id: to }, message },
    });
    return { externalId: res?.message_id };
  },

  parseWebhook(body): WebhookParseResult {
    const payload = body as InstagramWebhookBody;
    const messages: InboundMessage[] = [];

    for (const entry of payload?.entry ?? []) {
      // O id da entry e a conta que recebeu; usamos para ignorar o eco.
      const selfId = entry?.id;
      for (const event of entry?.messaging ?? []) {
        const senderId = event?.sender?.id;
        if (!senderId) continue;
        // is_echo marca as mensagens que nos mesmos enviamos.
        if (event.message?.is_echo || senderId === selfId) continue;
        // Reacoes e leituras nao viram mensagem de atendimento.
        if (!event.message && !event.postback) continue;

        if (event.postback) {
          messages.push({
            contactExternalId: senderId,
            externalId: event.postback.mid,
            type: "TEXT",
            content: event.postback.title || event.postback.payload || "",
            timestamp: event.timestamp ? new Date(event.timestamp) : undefined,
          });
          continue;
        }

        const msg = event.message!;
        if (msg.deleted || msg.is_deleted) continue;
        const { type, content, mediaUrl } = extractContent(msg);

        messages.push({
          contactExternalId: senderId,
          externalId: msg.mid,
          type,
          content,
          mediaUrl,
          // A CDN do Instagram serve o arquivo sem autenticacao, mas a URL
          // expira: por isso baixamos e guardamos assim que chega.
          mediaRef: mediaUrl ? { kind: "url", url: mediaUrl } : undefined,
          timestamp: event.timestamp ? new Date(event.timestamp) : undefined,
        });
      }
    }

    // O Instagram nao entrega status de leitura por mensagem no mesmo formato
    // do WhatsApp; tratamos como enviado no momento do POST.
    return { messages, statuses: [] };
  },

  verifyWebhook(credentials, params) {
    return verifyMetaWebhook((credentials as InstagramCredentials).verifyToken, params);
  },

  verifySignature(credentials, rawBody, headers) {
    return verifyMetaSignature((credentials as InstagramCredentials).appSecret, rawBody, headers);
  },

  async sendTyping(_channel, credentials, to, state) {
    const c = credentials as InstagramCredentials;
    await request(graphUrl(c.apiVersion, `${c.igBusinessId}/messages`), {
      method: "POST",
      headers: { Authorization: `Bearer ${c.accessToken}` },
      body: {
        recipient: { id: to },
        sender_action: state === "on" ? "typing_on" : "typing_off",
      },
      timeoutMs: 8000,
    });
  },

  async checkStatus(_channel, credentials) {
    const c = credentials as InstagramCredentials;
    const res = await request<{ id?: string; username?: string }>(
      `${graphUrl(c.apiVersion, c.igBusinessId)}?fields=id,username`,
      { headers: { Authorization: `Bearer ${c.accessToken}` } },
    );
    if (res?.id) return { status: "CONNECTED", message: res.username ? `@${res.username}` : undefined };
    return { status: "ERROR", message: "Nao foi possivel validar a conta do Instagram." };
  },
};

/// Busca nome e foto do contato. O webhook do Instagram so manda o IGSID, e o
/// perfil precisa de uma chamada separada — feita fora do caminho critico.
export async function fetchInstagramProfile(
  credentials: InstagramCredentials,
  igsid: string,
): Promise<{ name?: string; avatarUrl?: string }> {
  try {
    const res = await request<{ name?: string; username?: string; profile_pic?: string }>(
      `${graphUrl(credentials.apiVersion, igsid)}?fields=name,username,profile_pic`,
      { headers: { Authorization: `Bearer ${credentials.accessToken}` }, timeoutMs: 8000 },
    );
    return {
      name: res?.name || (res?.username ? `@${res.username}` : undefined),
      avatarUrl: res?.profile_pic,
    };
  } catch {
    // Perfis sem permissao de leitura sao comuns; seguimos so com o IGSID.
    return {};
  }
}

// ---------------------------------------------------------------------------

type InstagramWebhookBody = {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    messaging?: Array<{
      sender?: { id?: string };
      recipient?: { id?: string };
      timestamp?: number;
      message?: InstagramMessage;
      postback?: { mid?: string; title?: string; payload?: string };
    }>;
  }>;
};

type InstagramMessage = {
  mid?: string;
  text?: string;
  is_echo?: boolean;
  is_deleted?: boolean;
  deleted?: boolean;
  is_unsupported?: boolean;
  attachments?: Array<{ type?: string; payload?: { url?: string; title?: string } }>;
  reply_to?: { mid?: string; story?: { url?: string; id?: string } };
};

function extractContent(msg: InstagramMessage): {
  type: MessageType;
  content: string;
  mediaUrl?: string;
} {
  if (msg.text) {
    // Resposta a story: contextualiza para a IA nao responder no vazio.
    if (msg.reply_to?.story) {
      return { type: "TEXT", content: `[respondendo a um story] ${msg.text}` };
    }
    return { type: "TEXT", content: msg.text };
  }

  const attachment = msg.attachments?.[0];
  if (attachment) {
    const url = attachment.payload?.url;
    switch (attachment.type) {
      case "image":
        return { type: "IMAGE", content: "[imagem recebida]", mediaUrl: url };
      case "audio":
        return { type: "AUDIO", content: "[audio recebido]", mediaUrl: url };
      case "video":
        return { type: "VIDEO", content: "[video recebido]", mediaUrl: url };
      case "file":
        return { type: "DOCUMENT", content: "[documento recebido]", mediaUrl: url };
      case "story_mention":
        return { type: "IMAGE", content: "[mencionou voce em um story]", mediaUrl: url };
      case "share":
        return { type: "TEXT", content: "[compartilhou uma publicacao]", mediaUrl: url };
      default:
        return { type: "UNKNOWN", content: "[anexo nao suportado]", mediaUrl: url };
    }
  }

  if (msg.is_unsupported) return { type: "UNKNOWN", content: "[mensagem nao suportada]" };
  return { type: "UNKNOWN", content: "[mensagem vazia]" };
}

function attachmentType(mime?: string): "image" | "video" | "audio" | "file" {
  if (!mime) return "file";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}
