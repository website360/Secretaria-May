import type { ChannelType } from "@prisma/client";
import { prisma } from "./prisma";

export function currentPeriod(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

const UNLIMITED = -1;

export type PlanSnapshot = {
  planName: string;
  status: string;
  limits: {
    maxUsers: number;
    maxChannels: number;
    maxMonthlyMessages: number;
    maxKnowledgeItems: number;
    allowedChannels: ChannelType[];
  };
  usage: {
    users: number;
    channels: number;
    monthlyMessages: number;
    knowledgeItems: number;
  };
};

export async function getPlanSnapshot(companyId: string): Promise<PlanSnapshot | null> {
  const subscription = await prisma.subscription.findUnique({
    where: { companyId },
    include: { plan: true },
  });
  if (!subscription) return null;

  const [users, channels, knowledgeItems, counter] = await Promise.all([
    prisma.user.count({ where: { companyId, isActive: true } }),
    prisma.channel.count({ where: { companyId } }),
    prisma.knowledgeItem.count({ where: { companyId, isActive: true } }),
    prisma.usageCounter.findUnique({
      where: { companyId_period: { companyId, period: currentPeriod() } },
    }),
  ]);

  return {
    planName: subscription.plan.name,
    status: subscription.status,
    limits: {
      maxUsers: subscription.plan.maxUsers,
      maxChannels: subscription.plan.maxChannels,
      maxMonthlyMessages: subscription.plan.maxMonthlyMessages,
      maxKnowledgeItems: subscription.plan.maxKnowledgeItems,
      allowedChannels: subscription.plan.allowedChannels,
    },
    usage: {
      users,
      channels,
      knowledgeItems,
      monthlyMessages: (counter?.messagesIn ?? 0) + (counter?.messagesOut ?? 0),
    },
  };
}

function within(used: number, limit: number): boolean {
  return limit === UNLIMITED || used < limit;
}

export async function assertCanAddUser(companyId: string) {
  const snap = await getPlanSnapshot(companyId);
  if (!snap) throw new Error("Empresa sem plano ativo.");
  if (!within(snap.usage.users, snap.limits.maxUsers)) {
    throw new Error(
      `O plano ${snap.planName} permite ${snap.limits.maxUsers} usuario(s). Faca upgrade para adicionar mais.`,
    );
  }
}

export async function assertCanAddChannel(companyId: string, type: ChannelType) {
  const snap = await getPlanSnapshot(companyId);
  if (!snap) throw new Error("Empresa sem plano ativo.");
  if (!within(snap.usage.channels, snap.limits.maxChannels)) {
    throw new Error(
      `O plano ${snap.planName} permite ${snap.limits.maxChannels} canal(is) conectado(s).`,
    );
  }
  const allowed = snap.limits.allowedChannels;
  if (allowed.length > 0 && !allowed.includes(type)) {
    throw new Error(`O plano ${snap.planName} nao inclui o canal ${type}.`);
  }
}

export async function assertCanAddKnowledgeItem(companyId: string) {
  const snap = await getPlanSnapshot(companyId);
  if (!snap) throw new Error("Empresa sem plano ativo.");
  if (!within(snap.usage.knowledgeItems, snap.limits.maxKnowledgeItems)) {
    throw new Error(
      `O plano ${snap.planName} permite ${snap.limits.maxKnowledgeItems} itens na base de conhecimento.`,
    );
  }
}

/// Checado no worker antes de a IA responder. Nao bloqueia o recebimento de
/// mensagens — o cliente nunca deve perder mensagem por estouro de cota, so
/// para de receber resposta automatica.
export async function hasMessageQuota(companyId: string): Promise<boolean> {
  const snap = await getPlanSnapshot(companyId);
  if (!snap) return false;
  if (snap.status === "CANCELED") return false;
  return within(snap.usage.monthlyMessages, snap.limits.maxMonthlyMessages);
}

export type UsageDelta = Partial<{
  messagesIn: number;
  messagesOut: number;
  aiReplies: number;
  aiTokensIn: number;
  aiTokensOut: number;
  audioSeconds: number;
  imagesAnalyzed: number;
  documentsRead: number;
}>;

export async function bumpUsage(companyId: string, delta: UsageDelta) {
  const period = currentPeriod();
  const increments = {
    messagesIn: delta.messagesIn ?? 0,
    messagesOut: delta.messagesOut ?? 0,
    aiReplies: delta.aiReplies ?? 0,
    aiTokensIn: delta.aiTokensIn ?? 0,
    aiTokensOut: delta.aiTokensOut ?? 0,
    audioSeconds: delta.audioSeconds ?? 0,
    imagesAnalyzed: delta.imagesAnalyzed ?? 0,
    documentsRead: delta.documentsRead ?? 0,
  };
  await prisma.usageCounter.upsert({
    where: { companyId_period: { companyId, period } },
    create: { companyId, period, ...increments },
    update: {
      messagesIn: { increment: increments.messagesIn },
      messagesOut: { increment: increments.messagesOut },
      aiReplies: { increment: increments.aiReplies },
      aiTokensIn: { increment: increments.aiTokensIn },
      aiTokensOut: { increment: increments.aiTokensOut },
      audioSeconds: { increment: increments.audioSeconds },
      imagesAnalyzed: { increment: increments.imagesAnalyzed },
      documentsRead: { increment: increments.documentsRead },
    },
  });
}
