import { NextResponse } from "next/server";
import type { ChannelType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { publishEvent } from "@/lib/events";
import { decryptCredentials, getProvider } from "@/channels/registry";
import { handleInboundMessage, handleStatusUpdates } from "@/services/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROVIDER_BY_SLUG: Record<string, ChannelType> = {
  evolution_go: "EVOLUTION_GO",
  evolution: "EVOLUTION",
  zapi: "ZAPI",
  meta_whatsapp: "META_WHATSAPP",
  instagram: "INSTAGRAM",
};

type Params = { params: Promise<{ provider: string; token: string }> };

/// Handshake de verificacao da Meta (WhatsApp Oficial e Instagram).
export async function GET(request: Request, { params }: Params) {
  const { provider: slug, token } = await params;
  const channel = await loadChannel(slug, token);
  if (!channel) return new NextResponse("not found", { status: 404 });

  const provider = getProvider(channel.type);
  if (!provider.verifyWebhook) return NextResponse.json({ ok: true });

  try {
    const url = new URL(request.url);
    const challenge = provider.verifyWebhook(decryptCredentials(channel), url.searchParams);
    if (challenge === null) return new NextResponse("forbidden", { status: 403 });
    // A Meta espera o challenge cru, sem JSON.
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  } catch (err) {
    console.error("[webhook] falha na verificacao:", err);
    return new NextResponse("error", { status: 500 });
  }
}

export async function POST(request: Request, { params }: Params) {
  const { provider: slug, token } = await params;
  const channel = await loadChannel(slug, token);
  // Sempre 200 para o provedor nao entrar em retry infinito por um canal que
  // o cliente removeu do painel.
  if (!channel) return NextResponse.json({ ok: true });

  const rawBody = await request.text();
  if (!rawBody) return NextResponse.json({ ok: true });

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: true });
  }

  const provider = getProvider(channel.type);

  let credentials;
  try {
    credentials = decryptCredentials(channel);
  } catch (err) {
    console.error(`[webhook] canal ${channel.id} sem credenciais legiveis`, err);
    return NextResponse.json({ ok: true });
  }

  if (provider.verifySignature && !provider.verifySignature(credentials, rawBody, request.headers)) {
    console.warn(`[webhook] assinatura invalida no canal ${channel.id}`);
    return new NextResponse("invalid signature", { status: 401 });
  }

  // Respondemos rapido e processamos em seguida: os provedores tem timeout
  // curto e reentregam o payload se demorarmos.
  try {
    const result = provider.parseWebhook(body, request.headers);

    if (result.connection) {
      await prisma.channel.update({
        where: { id: channel.id },
        data: {
          status:
            result.connection.status === "CONNECTED"
              ? "CONNECTED"
              : result.connection.status === "DISCONNECTED"
                ? "DISCONNECTED"
                : "ERROR",
          externalId: result.connection.externalId ?? channel.externalId,
          lastError: result.connection.error ?? null,
          lastSyncAt: new Date(),
        },
      });
      await publishEvent(channel.companyId, { type: "channel.updated", channelId: channel.id });
    }

    for (const message of result.messages) {
      await handleInboundMessage(channel, message);
    }

    if (result.statuses.length > 0) {
      await handleStatusUpdates(channel, result.statuses);
    }
  } catch (err) {
    console.error(`[webhook] erro ao processar canal ${channel.id}:`, err);
  }

  return NextResponse.json({ ok: true });
}

async function loadChannel(slug: string, token: string) {
  const type = PROVIDER_BY_SLUG[slug.toLowerCase()];
  if (!type) return null;

  const channel = await prisma.channel.findUnique({ where: { webhookToken: token } });
  if (!channel || channel.type !== type) return null;

  const company = await prisma.company.findUnique({
    where: { id: channel.companyId },
    select: { isActive: true },
  });
  if (!company?.isActive) return null;

  return channel;
}
