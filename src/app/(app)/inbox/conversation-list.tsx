"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { ChannelType, ConversationStatus } from "@prisma/client";
import { cn, relativeTime } from "@/lib/utils";
import { Avatar, EmptyState } from "@/components/ui";
import { FILTERS, type InboxFilter } from "./filters";

export type ConversationRow = {
  id: string;
  status: ConversationStatus;
  name: string;
  avatarUrl: string | null;
  preview: string | null;
  lastMessageAt: string;
  unreadCount: number;
  channelLabel: string;
  channelType: ChannelType;
  assignedName: string | null;
  assignedToMe: boolean;
  handoffReason: string | null;
};

export function ConversationList({
  conversations,
  selectedId,
  filter,
  search,
  counts,
}: {
  conversations: ConversationRow[];
  selectedId: string | null;
  filter: InboxFilter;
  search: string;
  counts: Record<InboxFilter, number>;
}) {
  return (
    <div className="flex w-80 shrink-0 flex-col border-r border-line bg-surface">
      <div className="space-y-3 border-b border-line p-3">
        <SearchBox initial={search} />
        <div className="flex gap-1 overflow-x-auto pb-0.5">
          {FILTERS.map((item) => (
            <FilterTab
              key={item.key}
              filterKey={item.key}
              label={item.label}
              count={counts[item.key] ?? 0}
              active={filter === item.key}
            />
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {conversations.length === 0 ? (
          <EmptyState
            title="Nada por aqui"
            description={
              filter === "queued"
                ? "Nenhum atendimento aguardando na fila."
                : "Nenhuma conversa neste filtro."
            }
          />
        ) : (
          conversations.map((conv) => (
            <ConversationItem key={conv.id} conversation={conv} selected={conv.id === selectedId} />
          ))
        )}
      </div>
    </div>
  );
}

function FilterTab({
  filterKey,
  label,
  count,
  active,
}: {
  filterKey: InboxFilter;
  label: string;
  count: number;
  active: boolean;
}) {
  const searchParams = useSearchParams();
  const params = new URLSearchParams(searchParams.toString());
  params.set("f", filterKey);
  // Trocar de filtro nao deve manter aberta uma conversa que sumiu da lista.
  params.delete("c");

  return (
    <Link
      href={`/inbox?${params.toString()}`}
      className={cn(
        "shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
        active ? "bg-brand text-brand-ink" : "text-muted hover:bg-elevated hover:text-ink",
      )}
    >
      {label}
      {count > 0 ? <span className="ml-1.5 opacity-70">{count}</span> : null}
    </Link>
  );
}

function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(initial);

  useEffect(() => setValue(initial), [initial]);

  useEffect(() => {
    if (value === initial) return;
    const timer = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (value.trim()) params.set("q", value.trim());
      else params.delete("q");
      router.replace(`${pathname}?${params.toString()}`);
    }, 350);
    return () => clearTimeout(timer);
  }, [value, initial, pathname, router, searchParams]);

  return (
    <div className="relative">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Buscar por nome ou telefone"
        className="input pl-9 text-sm"
      />
    </div>
  );
}

function ConversationItem({
  conversation,
  selected,
}: {
  conversation: ConversationRow;
  selected: boolean;
}) {
  const searchParams = useSearchParams();
  const params = new URLSearchParams(searchParams.toString());
  params.set("c", conversation.id);

  return (
    <Link
      href={`/inbox?${params.toString()}`}
      className={cn(
        "flex gap-3 border-b border-line/60 px-3 py-3 transition",
        selected ? "bg-brand/10" : "hover:bg-elevated",
      )}
    >
      <Avatar name={conversation.name} url={conversation.avatarUrl} size={40} />

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-sm font-medium text-ink">{conversation.name}</p>
          <span className="shrink-0 text-[11px] text-muted">
            {relativeTime(conversation.lastMessageAt)}
          </span>
        </div>

        <p className="mt-0.5 truncate text-xs text-muted">
          {conversation.preview ?? "Sem mensagens ainda"}
        </p>

        <div className="mt-1.5 flex items-center gap-1.5">
          <StatusBadge conversation={conversation} />
          <span className="truncate text-[10px] text-muted">{conversation.channelLabel}</span>
          {conversation.unreadCount > 0 ? (
            <span className="ml-auto shrink-0 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-ink">
              {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

function StatusBadge({ conversation }: { conversation: ConversationRow }) {
  switch (conversation.status) {
    case "BOT":
      return <span className="badge bg-violet-500/15 text-violet-600 dark:text-violet-400">🤖 IA</span>;
    case "QUEUED":
      return (
        <span
          className="badge bg-amber-500/15 text-amber-600 dark:text-amber-400"
          title={conversation.handoffReason ?? undefined}
        >
          ⏳ Na fila
        </span>
      );
    case "ASSIGNED":
      return (
        <span
          className={cn(
            "badge truncate",
            conversation.assignedToMe
              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              : "bg-sky-500/15 text-sky-600 dark:text-sky-400",
          )}
        >
          {conversation.assignedToMe ? "Voce" : (conversation.assignedName ?? "Atribuido")}
        </span>
      );
    case "RESOLVED":
      return <span className="badge bg-muted/15 text-muted">✅ Resolvido</span>;
  }
}
