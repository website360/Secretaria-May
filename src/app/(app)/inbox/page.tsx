import { Inbox } from "lucide-react";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCompanyActor } from "@/lib/guards";
import { getProvider } from "@/channels/registry";
import { EmptyState } from "@/components/ui";
import { ConversationList } from "./conversation-list";
import { ChatPanel } from "./chat-panel";
import { RealtimeRefresher } from "./realtime-refresher";
import { FILTERS, type InboxFilter } from "./filters";

export const metadata = { title: "Atendimento — Secretaria IA" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<{ c?: string; f?: string; q?: string }>;

export default async function InboxPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireCompanyActor();
  const { c: selectedId, f, q } = await searchParams;

  const filter: InboxFilter = FILTERS.some((item) => item.key === f)
    ? (f as InboxFilter)
    : "queued";
  const search = (q ?? "").trim();

  const where: Prisma.ConversationWhereInput = {
    companyId: actor.companyId,
    ...statusFilter(filter, actor.id),
    ...(search
      ? {
          contact: {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { phone: { contains: search.replace(/\D/g, "") } },
            ],
          },
        }
      : {}),
  };

  const [conversations, counts, agents, tags] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      take: 80,
      include: {
        contact: { select: { name: true, phone: true, avatarUrl: true, externalId: true } },
        channel: { select: { type: true, name: true } },
        assignedUser: { select: { id: true, name: true } },
      },
    }),
    countsByFilter(actor.companyId, actor.id),
    prisma.user.findMany({
      where: { companyId: actor.companyId, isActive: true },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
    prisma.tag.findMany({
      where: { companyId: actor.companyId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, color: true },
    }),
  ]);

  const selected = selectedId
    ? await prisma.conversation.findFirst({
        where: { id: selectedId, companyId: actor.companyId },
        include: {
          contact: true,
          channel: { select: { id: true, name: true, type: true, aiEnabled: true } },
          assignedUser: { select: { id: true, name: true } },
          tags: { select: { tagId: true } },
          messages: {
            orderBy: { createdAt: "asc" },
            take: 200,
            include: { senderUser: { select: { name: true } } },
          },
        },
      })
    : null;

  return (
    <div className="flex h-full min-h-0">
      <RealtimeRefresher />

      <ConversationList
        filter={filter}
        search={search}
        counts={counts}
        selectedId={selected?.id ?? null}
        conversations={conversations.map((conv) => ({
          id: conv.id,
          status: conv.status,
          name: conv.contact.name || conv.contact.phone || conv.contact.externalId,
          avatarUrl: conv.contact.avatarUrl,
          preview: conv.lastMessagePreview,
          lastMessageAt: conv.lastMessageAt.toISOString(),
          unreadCount: conv.unreadCount,
          channelLabel: getProvider(conv.channel.type).label,
          channelType: conv.channel.type,
          assignedName: conv.assignedUser?.name ?? null,
          assignedToMe: conv.assignedUserId === actor.id,
          handoffReason: conv.handoffReason,
        }))}
      />

      {selected ? (
        <ChatPanel
          currentUserId={actor.id}
          agents={agents.filter((agent) => agent.id !== actor.id)}
          tags={tags}
          conversation={{
            id: selected.id,
            status: selected.status,
            handoffReason: selected.handoffReason,
            aiSummary: selected.aiSummary,
            assignedUserId: selected.assignedUserId,
            assignedName: selected.assignedUser?.name ?? null,
            tagIds: selected.tags.map((t) => t.tagId),
            channelLabel: getProvider(selected.channel.type).label,
            channelAiEnabled: selected.channel.aiEnabled,
            contact: {
              name: selected.contact.name,
              phone: selected.contact.phone,
              email: selected.contact.email,
              externalId: selected.contact.externalId,
              avatarUrl: selected.contact.avatarUrl,
              notes: selected.contact.notes,
            },
          }}
          messages={selected.messages.map((message) => ({
            id: message.id,
            direction: message.direction,
            senderType: message.senderType,
            senderName: message.senderUser?.name ?? null,
            type: message.type,
            content: message.content,
            // Servimos pela nossa rota: a URL do provedor expira em horas.
            mediaUrl: message.mediaStorageKey ? `/api/media/${message.id}` : null,
            mediaMimeType: message.mediaMimeType,
            mediaFileName: message.mediaFileName,
            mediaSizeBytes: message.mediaSizeBytes,
            mediaStatus: message.mediaStatus,
            mediaError: message.mediaError,
            mediaDurationSeconds: message.mediaDurationSeconds,
            transcript: message.transcript,
            status: message.status,
            failureReason: message.failureReason,
            isInternal: message.isInternal,
            createdAt: message.createdAt.toISOString(),
          }))}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={<Inbox size={40} />}
            title="Selecione um atendimento"
            description="Escolha uma conversa na lista ao lado para ver o historico e responder."
          />
        </div>
      )}
    </div>
  );
}

function statusFilter(filter: InboxFilter, userId: string): Prisma.ConversationWhereInput {
  switch (filter) {
    case "queued":
      return { status: "QUEUED" };
    case "mine":
      return { status: "ASSIGNED", assignedUserId: userId };
    case "bot":
      return { status: "BOT" };
    case "all":
      return { status: { in: ["BOT", "QUEUED", "ASSIGNED"] } };
    case "resolved":
      return { status: "RESOLVED" };
  }
}

async function countsByFilter(companyId: string, userId: string) {
  const [queued, mine, bot, resolved] = await Promise.all([
    prisma.conversation.count({ where: { companyId, status: "QUEUED" } }),
    prisma.conversation.count({ where: { companyId, status: "ASSIGNED", assignedUserId: userId } }),
    prisma.conversation.count({ where: { companyId, status: "BOT" } }),
    prisma.conversation.count({ where: { companyId, status: "RESOLVED" } }),
  ]);
  return { queued, mine, bot, all: queued + mine + bot, resolved };
}
