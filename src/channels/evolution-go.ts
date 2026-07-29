import { randomUUID } from "node:crypto";
import type { MessageType } from "@prisma/client";
import { normalizePhone } from "@/lib/utils";
import { getEvolutionGoServer } from "@/lib/settings";
import { request, requiredField, stripTrailingSlash } from "./http";
import { fromBase64 } from "./media";
import {
  ChannelError,
  type ChannelProvider,
  type EvolutionGoCredentials,
  type InboundMessage,
  type MediaRef,
  type StatusUpdate,
  type WebhookParseResult,
} from "./types";

/// Evolution Go — WhatsApp nao-oficial escrito em Go sobre a whatsmeow.
/// Docs: https://docs.evolutionfoundation.com.br/evolution-go
///
/// Nao confundir com a Evolution API (Node + Baileys, em `evolution.ts`): sao
/// projetos diferentes, com endpoints e formato de webhook proprios.
/// Diferencas que mudam a integracao:
///   - autenticacao no header `apikey`, e a instancia e o proprio token
///     (nao vai nome de instancia no path);
///   - envelope do webhook e `{ event, data, instanceId, instanceToken }`;
///   - a midia chega em base64 dentro do webhook, sem download posterior.
///
/// Este e o unico canal hospedado pela plataforma: o servidor fica em
/// /admin/integracoes e a instancia do cliente e criada por `provision`. Por
/// isso `credentialFields` e vazio — o cliente escolhe o canal, da um nome e le
/// o QR, sem nunca ver URL nem token.
export const evolutionGoProvider: ChannelProvider = {
  type: "EVOLUTION_GO",
  label: "WhatsApp (QR code)",
  supportsQrCode: true,
  credentialFields: [],

  validateCredentials(raw) {
    return {
      baseUrl: stripTrailingSlash(requiredField(raw, "baseUrl", "URL da Evolution Go")),
      apiKey: requiredField(raw, "apiKey", "Token da instancia"),
      instanceId: raw.instanceId || undefined,
      instanceName: raw.instanceName || undefined,
    } satisfies EvolutionGoCredentials;
  },

  /// Cria a instancia no servidor da plataforma. O token vai daqui: a Evolution
  /// Go aceita o token escolhido por quem chama e depois resolve a instancia
  /// por ele, o que nos poupa de guardar a GLOBAL_API_KEY no canal.
  async provision({ channelName }) {
    const server = await getEvolutionGoServer();
    if (!server) {
      throw new ChannelError(
        "O servidor de WhatsApp ainda nao foi configurado pela plataforma. Avise o administrador.",
      );
    }

    const token = randomUUID();
    // O nome e unico no servidor inteiro; o sufixo evita colidir com o canal
    // de outra empresa que tenha escolhido o mesmo nome.
    const instanceName = `${slugify(channelName)}-${randomUUID().slice(0, 8)}`;

    const created = await request<CreateResponse>(`${server.baseUrl}/instance/create`, {
      method: "POST",
      headers: { apikey: server.apiKey },
      body: { name: instanceName, token },
    });

    const instanceId = created?.data?.id;
    if (!instanceId) {
      throw new ChannelError("A Evolution Go criou a instancia mas nao devolveu o id.");
    }

    return {
      baseUrl: server.baseUrl,
      apiKey: token,
      instanceId,
      instanceName,
    } satisfies EvolutionGoCredentials;
  },

  /// Apagar a instancia exige a chave global, entao passa por aqui e nao pelo
  /// token do canal.
  async deprovision(_channel, credentials) {
    const c = credentials as EvolutionGoCredentials;
    if (!c.instanceId) return;

    const server = await getEvolutionGoServer();
    if (!server) return;

    await request(`${server.baseUrl}/instance/delete/${c.instanceId}`, {
      method: "DELETE",
      headers: { apikey: server.apiKey },
    });
  },

  async send(_channel, credentials, to, payload) {
    const c = credentials as EvolutionGoCredentials;
    const number = normalizePhone(to);
    const headers = { apikey: c.apiKey };

    if (payload.kind === "text") {
      const res = await request<SendResponse>(`${c.baseUrl}/send/text`, {
        method: "POST",
        headers,
        body: { number, text: payload.text },
      });
      return { externalId: extractMessageId(res) };
    }

    const res = await request<SendResponse>(`${c.baseUrl}/send/media`, {
      method: "POST",
      headers,
      body: {
        number,
        url: payload.url,
        type: mediaTypeFromMime(payload.mimeType),
        caption: payload.caption,
        filename: payload.fileName,
      },
    });
    return { externalId: extractMessageId(res) };
  },

  parseWebhook(body): WebhookParseResult {
    const event = body as EvolutionGoWebhook;
    const messages: InboundMessage[] = [];
    const statuses: StatusUpdate[] = [];
    let connection: WebhookParseResult["connection"];

    switch (event?.event) {
      case "Message": {
        const parsed = parseMessage(event.data as EvolutionGoMessage);
        if (parsed) messages.push(parsed);
        break;
      }

      case "Receipt": {
        // `ReadSelf` e a leitura feita por nos em outro aparelho; nao diz nada
        // sobre a mensagem ter chegado ao contato.
        const mapped = mapReceipt(event.state);
        const data = event.data as { MessageIDs?: string[] } | undefined;
        if (mapped) {
          for (const id of data?.MessageIDs ?? []) {
            statuses.push({ externalId: id, status: mapped });
          }
        }
        break;
      }

      case "Connected": {
        const data = event.data as { jid?: string } | undefined;
        connection = {
          status: "CONNECTED",
          externalId: data?.jid ? normalizePhone(data.jid) : undefined,
        };
        break;
      }

      case "Disconnected":
      case "LoggedOut":
        connection = { status: "DISCONNECTED" };
        break;

      default:
        break;
    }

    return { messages, statuses, connection };
  },

  /// A midia ja veio no webhook; `fetchChannelMedia` resolve refs `inline` sem
  /// chegar aqui. Este metodo existe so para dar um erro claro se algum dia
  /// chegar uma referencia de outro tipo.
  async fetchMedia(_channel, _credentials, ref) {
    if (ref.kind !== "inline") {
      throw new ChannelError(
        "A Evolution Go entrega a midia no proprio webhook. Ative WEBHOOK_FILES=true na instancia.",
      );
    }
    return fromBase64(ref.base64, ref.mimeType ?? "application/octet-stream", ref.fileName);
  },

  /// Idempotente de proposito: a tela chama isto em loop enquanto o QR esta
  /// aberto, tanto para renovar a imagem (o codigo gira a cada ~40s) quanto
  /// para perceber que o cliente leu e a instancia conectou.
  async connect(_channel, credentials, webhookUrl) {
    const c = credentials as EvolutionGoCredentials;
    const headers = { apikey: c.apiKey };

    // O connect vem PRIMEIRO, e nao depois de consultar o status, porque
    // /instance/status tem efeito colateral: quando nao ha cliente rodando ele
    // sobe um por conta propria, sem as inscricoes de evento nem o webhook. O
    // /instance/connect seguinte encontrava esse cliente meia-boca, concluia
    // "instance already running" e nao subia o certo — e ai o QR nunca nascia.
    //
    // Aqui tambem e onde um token morto estoura, com mensagem clara, em vez de
    // virar um "aguardando QR" eterno.
    await request(`${c.baseUrl}/instance/connect`, {
      method: "POST",
      headers,
      body: { webhookUrl, subscribe: ["ALL"], immediate: true },
    });

    // Ja pareado: nao ha QR nenhum a mostrar. O status responde 400 quando o
    // cliente esta parado, e isso aqui e situacao normal, nao erro.
    const current = await request<StatusResponse>(`${c.baseUrl}/instance/status`, {
      headers,
    }).catch(() => null);
    if (current?.data?.Connected) return { status: "CONNECTED" };

    // `Connect` dispara o cliente em background e retorna na hora, entao o QR
    // ainda nao existe neste ponto. O proprio /instance/qr espera ate 5s e
    // devolve 400 quando desiste; a insistencia daqui e o que faz o codigo
    // aparecer ja na primeira tentativa.
    //
    // A primeira leitura tambem espera: perguntar cedo demais pega o ponteiro
    // do cliente ainda vazio, e ai /instance/qr sobe um segundo cliente para a
    // mesma instancia.
    for (let attempt = 0; attempt < QR_ATTEMPTS; attempt++) {
      await sleep(QR_RETRY_MS);

      const qr = await readQr(c);
      if (qr?.qrcode) {
        return {
          status: "CONNECTING",
          qrCode: qr.qrcode.startsWith("data:")
            ? qr.qrcode
            : `data:image/png;base64,${qr.qrcode}`,
          message: "Leia o QR code no WhatsApp.",
        };
      }

      // O WhatsApp pode exigir passkey em vez de QR. Nao ha imagem para
      // mostrar: o pareamento termina no WhatsApp Web.
      if (qr?.passkeyStage) {
        return {
          status: "CONNECTING",
          message: qr.passkeyOpenUrl
            ? `Esta conta pede confirmacao por passkey. Abra ${qr.passkeyOpenUrl} para concluir.`
            : "Esta conta pede confirmacao por passkey no WhatsApp Web.",
        };
      }

      // Pode ter conectado entre o inicio e agora (QR lido em outra aba).
      const status = await request<StatusResponse>(`${c.baseUrl}/instance/status`, {
        headers,
      }).catch(() => null);
      if (status?.data?.Connected) return { status: "CONNECTED" };
    }

    return { status: "CONNECTING", message: "Gerando o QR code..." };
  },

  async checkStatus(_channel, credentials) {
    const c = credentials as EvolutionGoCredentials;
    // Instancia criada mas nunca pareada responde 400 ("client disconnected").
    // Isso e ausencia de conexao, nao falha — nao pode marcar o canal como erro.
    const res = await request<StatusResponse>(`${c.baseUrl}/instance/status`, {
      headers: { apikey: c.apiKey },
    }).catch(() => null);

    if (res?.data?.Connected) {
      return { status: "CONNECTED", message: res.data.Name || undefined };
    }
    return { status: "CONNECTING", message: "Aguardando a leitura do QR code." };
  },

  async disconnect(_channel, credentials) {
    const c = credentials as EvolutionGoCredentials;
    // A rota de logout e DELETE, nao POST.
    await request(`${c.baseUrl}/instance/logout`, {
      method: "DELETE",
      headers: { apikey: c.apiKey },
    });
  },

  /// Nao existe `registerWebhook` aqui de proposito: na Evolution Go o webhook
  /// e registrado pelo mesmo endpoint que sobe o cliente, e quem chama esse
  /// endpoint e o `connect` acima.

  async sendTyping(_channel, credentials, to, state) {
    const c = credentials as EvolutionGoCredentials;
    // A presenca fica em /message, e o campo chama `state` (nao `presence`).
    await request(`${c.baseUrl}/message/presence`, {
      method: "POST",
      headers: { apikey: c.apiKey },
      body: {
        number: normalizePhone(to),
        state: state === "on" ? "composing" : "paused",
      },
      timeoutMs: 8000,
    });
  },
};

// ---------------------------------------------------------------------------

const QR_ATTEMPTS = 3;
const QR_RETRY_MS = 1200;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/// Le o QR atual. Devolve `null` no 400 de "ainda nao tem QR", que e o estado
/// normal nos primeiros segundos depois do connect.
async function readQr(c: EvolutionGoCredentials): Promise<QrData | null> {
  const res = await request<QrResponse>(`${c.baseUrl}/instance/qr`, {
    headers: { apikey: c.apiKey },
  }).catch(() => null);
  return res?.data ?? null;
}

/// Nome legivel para o operador achar a instancia no manager da Evolution.
function slugify(value: string): string {
  const slug = value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/g, "");
  return slug || "whatsapp";
}

// ---------------------------------------------------------------------------

type SendResponse = {
  data?: { Info?: { ID?: string } };
  messageId?: string;
};

/// `StatusStruct` nao tem tag JSON no fonte da Evolution Go, entao sai em
/// PascalCase. `QrcodeStruct` tem, e sai em minusculo — a diferenca ja custou
/// um QR que nunca aparecia.
type StatusResponse = {
  data?: { Connected?: boolean; LoggedIn?: boolean; Name?: string };
};

type QrData = {
  qrcode?: string; // ja vem como data:image/png;base64,...
  code?: string;
  passkeyStage?: string;
  passkeyOpenUrl?: string;
};

type QrResponse = { data?: QrData };

type CreateResponse = { data?: { id?: string; name?: string; token?: string } };

type EvolutionGoWebhook = {
  event?: string;
  state?: string;
  instanceId?: string;
  instanceToken?: string;
  data?: unknown;
};

type EvolutionGoMessage = {
  Info?: {
    Chat?: string;
    Sender?: string;
    IsFromMe?: boolean;
    IsGroup?: boolean;
    ID?: string;
    Type?: string;
    MediaType?: string;
    PushName?: string;
    Timestamp?: string;
  };
  Message?: Record<string, unknown> & { base64?: string };
};

function parseMessage(item: EvolutionGoMessage): InboundMessage | null {
  const info = item?.Info;
  if (!info?.Chat) return null;
  if (info.IsFromMe) return null;
  // Grupos e status nao entram no atendimento um-a-um da secretaria.
  if (info.IsGroup || info.Chat.endsWith("@g.us") || info.Chat.includes("broadcast")) return null;

  const phone = normalizePhone(info.Chat);
  const parsed = extractContent(item.Message ?? {});

  // Com WEBHOOK_FILES=true a Evolution Go embute o arquivo decriptado.
  const base64 = item.Message?.base64;
  const mediaRef: MediaRef | undefined =
    parsed.hasMedia && base64
      ? { kind: "inline", base64, mimeType: parsed.mediaMimeType, fileName: parsed.fileName }
      : undefined;

  return {
    contactExternalId: phone,
    contactPhone: phone,
    contactName: info.PushName || undefined,
    externalId: info.ID,
    type: parsed.type,
    content: parsed.content,
    mediaMimeType: parsed.mediaMimeType,
    mediaFileName: parsed.fileName,
    mediaDurationSeconds: parsed.durationSeconds,
    mediaRef,
    timestamp: info.Timestamp ? new Date(info.Timestamp) : undefined,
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

/// O corpo da mensagem segue o formato do protocolo do WhatsApp, igual ao da
/// Evolution API — o que muda entre os dois projetos e o envelope, nao isto.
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

  const sticker = get<{ mimetype?: string }>("stickerMessage");
  if (sticker) {
    return {
      type: "STICKER",
      content: "[figurinha]",
      mediaMimeType: sticker.mimetype,
      hasMedia: true,
    };
  }

  const location = get<{ degreesLatitude?: number; degreesLongitude?: number; name?: string }>(
    "locationMessage",
  );
  if (location) {
    return {
      type: "LOCATION",
      content: `[localizacao: ${location.name ?? `${location.degreesLatitude}, ${location.degreesLongitude}`}]`,
    };
  }

  if (get("contactMessage") || get("contactsArrayMessage")) {
    return { type: "CONTACT_CARD", content: "[contato compartilhado]" };
  }

  const buttonReply = get<{ selectedDisplayText?: string }>("buttonsResponseMessage");
  if (buttonReply?.selectedDisplayText) {
    return { type: "TEXT", content: buttonReply.selectedDisplayText };
  }

  const listReply = get<{ title?: string }>("listResponseMessage");
  if (listReply?.title) return { type: "TEXT", content: listReply.title };

  return { type: "UNKNOWN", content: "[mensagem nao suportada]" };
}

function extractMessageId(res: SendResponse | undefined): string | undefined {
  return res?.data?.Info?.ID ?? res?.messageId;
}

function mediaTypeFromMime(mime?: string): "image" | "video" | "audio" | "document" {
  if (!mime) return "document";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

function mapReceipt(state?: string): StatusUpdate["status"] | null {
  switch ((state ?? "").toLowerCase()) {
    case "delivered":
      return "DELIVERED";
    case "read":
      return "READ";
    default:
      // "ReadSelf" e demais estados nao dizem nada sobre a entrega ao contato.
      return null;
  }
}
