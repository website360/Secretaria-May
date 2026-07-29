"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ChannelType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCompanyActor } from "@/lib/guards";
import { assertCanAddChannel } from "@/lib/plan";
import { publishEvent } from "@/lib/events";
import {
  decryptCredentials, encryptCredentials, getProvider, webhookUrlFor,
} from "@/channels/registry";
import { enqueueChannelSync } from "@/queue";

export type ChannelState = {
  error?: string;
  success?: string;
  qrCode?: string;
  /// Preenchido na criacao para a tela abrir o QR do canal recem-criado, e no
  /// `connect` para o modal saber que ja pode parar de insistir.
  channelId?: string;
  status?: "CONNECTED" | "CONNECTING" | "ERROR";
};

const CHANNEL_TYPES = ["EVOLUTION_GO", "EVOLUTION", "ZAPI", "META_WHATSAPP", "INSTAGRAM"] as const;

async function ownedChannel(channelId: string, companyId: string) {
  const channel = await prisma.channel.findFirst({ where: { id: channelId, companyId } });
  if (!channel) throw new Error("Canal nao encontrado.");
  return channel;
}

export async function createChannel(
  _prev: ChannelState,
  formData: FormData,
): Promise<ChannelState> {
  try {
    const actor = await assertCompanyActor("ADMIN");

    const parsed = z
      .object({
        name: z.string().trim().min(2, "Informe um nome para o canal."),
        type: z.enum(CHANNEL_TYPES),
      })
      .safeParse({ name: formData.get("name"), type: formData.get("type") });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    await assertCanAddChannel(actor.companyId, parsed.data.type as ChannelType);

    const provider = getProvider(parsed.data.type);

    // Canais hospedados pela plataforma (WhatsApp por QR) nao pedem nada ao
    // cliente: a conta e criada aqui, agora, e o QR aparece na tela em seguida.
    const credentials = provider.provision
      ? await provider.provision({
          companyId: actor.companyId,
          channelName: parsed.data.name,
        })
      : provider.validateCredentials(
          Object.fromEntries(
            provider.credentialFields.map((field) => [
              field.key,
              String(formData.get(`cred_${field.key}`) ?? ""),
            ]),
          ),
        );

    const channel = await prisma.channel.create({
      data: {
        companyId: actor.companyId,
        name: parsed.data.name,
        type: parsed.data.type,
        credentials: encryptCredentials(credentials),
        status: "DISCONNECTED",
      },
    });

    // Provedores que aceitam cadastrar webhook por API poupam o cliente de
    // colar a URL manualmente. Falhar aqui nao invalida o canal.
    if (provider.registerWebhook) {
      try {
        await provider.registerWebhook(channel, credentials, webhookUrlFor(channel));
      } catch (err) {
        console.warn(`[canais] webhook automatico falhou em ${channel.id}:`, err);
      }
    }

    await enqueueChannelSync(channel.id);
    revalidatePath("/canais");
    return {
      success: provider.supportsQrCode
        ? "Canal criado. Leia o QR code para conectar o WhatsApp."
        : "Canal criado. Conecte-o para comecar a receber mensagens.",
      channelId: channel.id,
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao criar o canal." };
  }
}

export async function updateChannelCredentials(
  _prev: ChannelState,
  formData: FormData,
): Promise<ChannelState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const channelId = String(formData.get("channelId") ?? "");
    const channel = await ownedChannel(channelId, actor.companyId);
    const provider = getProvider(channel.type);

    const existing = channel.credentials
      ? (decryptCredentials(channel) as Record<string, string>)
      : {};

    // Parte do que esta salvo nao aparece em formulario nenhum — o id da
    // instancia criada pela plataforma, por exemplo. Comecar do que ja existe
    // garante que renomear o canal nao apague esses campos.
    const raw: Record<string, string> = { ...existing };
    for (const field of provider.credentialFields) {
      const submitted = String(formData.get(`cred_${field.key}`) ?? "").trim();
      // Campo secreto deixado com a mascara: mantem o valor que ja estava salvo.
      raw[field.key] =
        field.secret && (submitted === "" || submitted === "********")
          ? (existing[field.key] ?? "")
          : submitted;
    }

    const credentials = provider.validateCredentials(raw);

    await prisma.channel.update({
      where: { id: channel.id },
      data: {
        name: String(formData.get("name") ?? channel.name).trim() || channel.name,
        credentials: encryptCredentials(credentials),
        lastError: null,
      },
    });

    await enqueueChannelSync(channel.id);
    revalidatePath("/canais");
    return { success: "Credenciais atualizadas." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao atualizar." };
  }
}

/// Inicia a conexao. Nos canais com QR code, devolve a imagem para a tela.
export async function connectChannel(channelId: string): Promise<ChannelState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const channel = await ownedChannel(channelId, actor.companyId);
    const provider = getProvider(channel.type);

    const credentials = decryptCredentials(channel);

    if (provider.registerWebhook) {
      try {
        await provider.registerWebhook(channel, credentials, webhookUrlFor(channel));
      } catch (err) {
        console.warn(`[canais] webhook automatico falhou em ${channel.id}:`, err);
      }
    }

    if (!provider.connect) {
      // Canais oficiais nao pareiam: so validamos as credenciais.
      const status = provider.checkStatus
        ? await provider.checkStatus(channel, credentials)
        : { status: "CONNECTED" as const };

      await prisma.channel.update({
        where: { id: channel.id },
        data: {
          status: status.status === "CONNECTED" ? "CONNECTED" : "ERROR",
          lastError: status.status === "CONNECTED" ? null : (status.message ?? "Falha"),
          lastSyncAt: new Date(),
        },
      });

      revalidatePath("/canais");
      return status.status === "CONNECTED"
        ? { success: `Canal validado com sucesso.${status.message ? ` (${status.message})` : ""}` }
        : { error: status.message ?? "Nao foi possivel validar as credenciais." };
    }

    const result = await provider.connect(channel, credentials, webhookUrlFor(channel));

    await prisma.channel.update({
      where: { id: channel.id },
      data: {
        status: result.status === "CONNECTED" ? "CONNECTED" : "CONNECTING",
        lastError: null,
      },
    });

    await publishEvent(actor.companyId, { type: "channel.updated", channelId: channel.id });
    revalidatePath("/canais");

    return {
      success:
        result.status === "CONNECTED"
          ? "WhatsApp conectado."
          : (result.message ?? "Conexao iniciada."),
      qrCode: result.qrCode,
      channelId: channel.id,
      status: result.status,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Falha ao conectar.";
    await prisma.channel
      .updateMany({ where: { id: channelId }, data: { status: "ERROR", lastError: message } })
      .catch(() => undefined);
    revalidatePath("/canais");
    return { error: message };
  }
}

export async function refreshChannelStatus(channelId: string): Promise<ChannelState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const channel = await ownedChannel(channelId, actor.companyId);
    const provider = getProvider(channel.type);
    if (!provider.checkStatus) return { error: "Este canal nao suporta verificacao de status." };

    const result = await provider.checkStatus(channel, decryptCredentials(channel));

    await prisma.channel.update({
      where: { id: channel.id },
      data: {
        status:
          result.status === "CONNECTED"
            ? "CONNECTED"
            : result.status === "CONNECTING"
              ? "CONNECTING"
              : "ERROR",
        lastError: result.status === "ERROR" ? (result.message ?? "Falha") : null,
        lastSyncAt: new Date(),
      },
    });

    revalidatePath("/canais");
    return { success: `Status: ${result.status.toLowerCase()}.` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao verificar." };
  }
}

export async function disconnectChannel(channelId: string): Promise<ChannelState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const channel = await ownedChannel(channelId, actor.companyId);
    const provider = getProvider(channel.type);

    if (provider.disconnect) {
      try {
        await provider.disconnect(channel, decryptCredentials(channel));
      } catch (err) {
        console.warn(`[canais] desconexao remota falhou em ${channel.id}:`, err);
      }
    }

    await prisma.channel.update({
      where: { id: channel.id },
      data: { status: "DISCONNECTED", lastError: null },
    });

    revalidatePath("/canais");
    return { success: "Canal desconectado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao desconectar." };
  }
}

export async function toggleChannelAi(channelId: string): Promise<ChannelState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const channel = await ownedChannel(channelId, actor.companyId);

    await prisma.channel.update({
      where: { id: channel.id },
      data: { aiEnabled: !channel.aiEnabled },
    });

    revalidatePath("/canais");
    return {
      success: channel.aiEnabled
        ? "IA desativada neste canal. Novos atendimentos vao direto para a fila humana."
        : "IA ativada neste canal.",
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao alterar." };
  }
}

export async function deleteChannel(channelId: string): Promise<ChannelState> {
  try {
    const actor = await assertCompanyActor("OWNER");
    const channel = await ownedChannel(channelId, actor.companyId);
    const provider = getProvider(channel.type);

    // Instancia criada por nos no servidor da plataforma tambem precisa sumir,
    // senao ela fica ocupando o servidor para sempre. Best-effort: se o
    // servidor estiver fora do ar, o canal daqui vai embora do mesmo jeito.
    if (provider.deprovision && channel.credentials) {
      try {
        await provider.deprovision(channel, decryptCredentials(channel));
      } catch (err) {
        console.warn(`[canais] remocao da instancia remota falhou em ${channel.id}:`, err);
      }
    }

    // Cascade leva conversas e mensagens junto — por isso a acao exige OWNER.
    await prisma.channel.deleteMany({ where: { id: channelId, companyId: actor.companyId } });

    revalidatePath("/canais");
    return { success: "Canal removido." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}
