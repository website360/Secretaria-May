import type { Channel, ChannelType } from "@prisma/client";
import { decrypt, encrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { evolutionProvider } from "./evolution";
import { evolutionGoProvider } from "./evolution-go";
import { instagramProvider } from "./instagram";
import { metaWhatsappProvider } from "./meta-whatsapp";
import { zapiProvider } from "./zapi";
import { downloadBinary, fromBase64 } from "./media";
import {
  ChannelError,
  type ChannelCredentials,
  type ChannelProvider,
  type FetchedMedia,
  type MediaRef,
  type TypingContext,
} from "./types";

const PROVIDERS: Record<ChannelType, ChannelProvider> = {
  EVOLUTION_GO: evolutionGoProvider,
  EVOLUTION: evolutionProvider,
  ZAPI: zapiProvider,
  META_WHATSAPP: metaWhatsappProvider,
  INSTAGRAM: instagramProvider,
};

export function getProvider(type: ChannelType): ChannelProvider {
  const provider = PROVIDERS[type];
  if (!provider) throw new ChannelError(`Canal "${type}" nao suportado.`);
  return provider;
}

export function allProviders(): ChannelProvider[] {
  return Object.values(PROVIDERS);
}

export function encryptCredentials(credentials: ChannelCredentials): string {
  return encrypt(JSON.stringify(credentials));
}

export function decryptCredentials(channel: Channel): ChannelCredentials {
  if (!channel.credentials) {
    throw new ChannelError("Canal sem credenciais cadastradas.");
  }
  return JSON.parse(decrypt(channel.credentials)) as ChannelCredentials;
}

/// Baixa a midia de uma mensagem recebida.
///
/// Referencias do tipo `url` sao publicas e nao precisam do provedor. As
/// demais (id da Meta, chave da Evolution) exigem credencial, entao delegamos
/// ao `fetchMedia` de cada um.
export async function fetchChannelMedia(
  channel: Channel,
  ref: MediaRef,
): Promise<FetchedMedia> {
  // O arquivo ja veio no webhook (Evolution Go): nao ha rede envolvida.
  if (ref.kind === "inline") {
    return fromBase64(ref.base64, ref.mimeType ?? "application/octet-stream", ref.fileName);
  }

  if (ref.kind === "url") {
    return downloadBinary(ref.url, ref.headers ?? {});
  }

  const provider = getProvider(channel.type);
  if (!provider.fetchMedia) {
    throw new ChannelError(`O canal ${provider.label} nao sabe baixar este tipo de midia.`);
  }
  return provider.fetchMedia(channel, decryptCredentials(channel), ref);
}

/// Sinaliza "digitando..." quando o provedor suporta. Nunca lanca: e um
/// detalhe de experiencia, e uma falha aqui nao pode segurar a resposta.
export async function sendTypingIndicator(
  channel: Channel,
  to: string,
  state: "on" | "off",
  context?: TypingContext,
): Promise<void> {
  const provider = getProvider(channel.type);
  if (!provider.sendTyping) return;
  try {
    await provider.sendTyping(channel, decryptCredentials(channel), to, state, context);
  } catch (err) {
    console.warn(`[canais] indicador de digitacao falhou em ${channel.id}:`, err);
  }
}

/// URL que o cliente cola no painel do provedor. O `webhookToken` no path e o
/// que impede qualquer um de injetar mensagem em um canal alheio.
export function webhookUrlFor(channel: Channel): string {
  const base = env().APP_URL.replace(/\/+$/, "");
  return `${base}/api/webhooks/${channel.type.toLowerCase()}/${channel.webhookToken}`;
}

/// Descreve o canal para a UI sem nunca devolver segredo.
export function describeChannel(channel: Channel) {
  const provider = getProvider(channel.type);
  let publicCredentials: Record<string, string> = {};

  if (channel.credentials) {
    try {
      const creds = decryptCredentials(channel) as Record<string, string>;
      publicCredentials = Object.fromEntries(
        provider.credentialFields.map((field) => [
          field.key,
          field.secret ? (creds[field.key] ? "********" : "") : (creds[field.key] ?? ""),
        ]),
      );
    } catch {
      publicCredentials = {};
    }
  }

  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    label: provider.label,
    status: channel.status,
    externalId: channel.externalId,
    aiEnabled: channel.aiEnabled,
    lastError: channel.lastError,
    supportsQrCode: provider.supportsQrCode,
    webhookUrl: webhookUrlFor(channel),
    credentialFields: provider.credentialFields,
    credentials: publicCredentials,
    createdAt: channel.createdAt,
  };
}

export type ChannelSummary = ReturnType<typeof describeChannel>;
