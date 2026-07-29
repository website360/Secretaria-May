"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  AlertCircle, Bot, Check, CheckCheck, ChevronDown, Clock, FileText, FileWarning,
  Hand, Loader2, Lock, Send, Sparkles, Tag as TagIcon, UserPlus,
} from "lucide-react";
import type { ConversationStatus, MessageStatus, SenderType } from "@prisma/client";
import { cn, formatPhone } from "@/lib/utils";
import { Avatar } from "@/components/ui";
import {
  assumeAction, forwardAction, markReadAction, reopenAction, resolveAction,
  returnToAiAction, returnToQueueAction, sendAgentMessage, toggleTagAction,
  type ActionState,
} from "./actions";

type MessageRow = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  senderType: SenderType;
  senderName: string | null;
  type: string;
  content: string;
  mediaUrl: string | null;
  mediaMimeType: string | null;
  mediaFileName: string | null;
  mediaSizeBytes: number | null;
  mediaStatus: string;
  mediaError: string | null;
  mediaDurationSeconds: number | null;
  transcript: string | null;
  status: MessageStatus;
  failureReason: string | null;
  isInternal: boolean;
  createdAt: string;
};

type ConversationDetail = {
  id: string;
  status: ConversationStatus;
  handoffReason: string | null;
  aiSummary: string | null;
  assignedUserId: string | null;
  assignedName: string | null;
  tagIds: string[];
  channelLabel: string;
  channelAiEnabled: boolean;
  contact: {
    name: string | null;
    phone: string | null;
    email: string | null;
    externalId: string;
    avatarUrl: string | null;
    notes: string | null;
  };
};

export function ChatPanel({
  conversation,
  messages,
  agents,
  tags,
  currentUserId,
}: {
  conversation: ConversationDetail;
  messages: MessageRow[];
  agents: Array<{ id: string; name: string; role: string }>;
  tags: Array<{ id: string; name: string; color: string }>;
  currentUserId: string;
}) {
  const [feedback, setFeedback] = useState<ActionState>({});
  const [pending, startTransition] = useTransition();

  // Abrir a conversa ja zera o contador de nao lidas para toda a equipe.
  useEffect(() => {
    void markReadAction(conversation.id);
  }, [conversation.id]);

  const isMine = conversation.assignedUserId === currentUserId;
  const contactName =
    conversation.contact.name || formatPhone(conversation.contact.phone) || conversation.contact.externalId;

  const run = (action: () => Promise<ActionState>) => {
    startTransition(async () => setFeedback(await action()));
  };

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <Avatar name={contactName} url={conversation.contact.avatarUrl} size={38} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{contactName}</p>
            <p className="truncate text-xs text-muted">
              {conversation.channelLabel}
              {conversation.contact.phone ? ` · ${formatPhone(conversation.contact.phone)}` : ""}
              {conversation.status === "ASSIGNED" && conversation.assignedName
                ? ` · com ${isMine ? "voce" : conversation.assignedName}`
                : ""}
            </p>
          </div>

          <Actions
            conversation={conversation}
            isMine={isMine}
            agents={agents}
            pending={pending}
            run={run}
          />
        </header>

        {feedback.error || feedback.success ? (
          <div
            className={cn(
              "px-4 py-2 text-xs",
              feedback.error
                ? "bg-red-500/10 text-red-600 dark:text-red-400"
                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
            )}
          >
            {feedback.error ?? feedback.success}
          </div>
        ) : null}

        {conversation.status === "QUEUED" && conversation.handoffReason ? (
          <div className="flex items-start gap-2 border-b border-line bg-amber-500/10 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-400">
            <Hand size={14} className="mt-0.5 shrink-0" />
            <span>
              <strong className="font-semibold">Aguardando atendimento:</strong>{" "}
              {conversation.handoffReason}
              {conversation.aiSummary ? (
                <span className="mt-1 block opacity-90">{conversation.aiSummary}</span>
              ) : null}
            </span>
          </div>
        ) : null}

        <MessageThread messages={messages} contactName={contactName} />

        <Composer conversationId={conversation.id} status={conversation.status} />
      </div>

      <ContactPanel conversation={conversation} tags={tags} pending={pending} run={run} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function Actions({
  conversation,
  isMine,
  agents,
  pending,
  run,
}: {
  conversation: ConversationDetail;
  isMine: boolean;
  agents: Array<{ id: string; name: string }>;
  pending: boolean;
  run: (action: () => Promise<ActionState>) => void;
}) {
  const [forwardOpen, setForwardOpen] = useState(false);

  if (conversation.status === "RESOLVED") {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => reopenAction(conversation.id))}
        className="btn-secondary text-xs"
      >
        Reabrir
      </button>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {!isMine ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => assumeAction(conversation.id))}
          className="btn-primary text-xs"
          title="Assumir este atendimento"
        >
          <UserPlus size={14} />
          Assumir
        </button>
      ) : null}

      <div className="relative">
        <button
          type="button"
          disabled={pending || agents.length === 0}
          onClick={() => setForwardOpen((open) => !open)}
          className="btn-secondary text-xs"
          title={agents.length === 0 ? "Nao ha outros atendentes ativos" : "Encaminhar"}
        >
          Encaminhar
          <ChevronDown size={13} />
        </button>

        {forwardOpen ? (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setForwardOpen(false)} />
            <div className="absolute right-0 z-20 mt-1.5 w-52 overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-lg">
              {agents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => {
                    setForwardOpen(false);
                    run(() => forwardAction(conversation.id, agent.id));
                  }}
                  className="block w-full px-3 py-2 text-left text-sm text-ink transition hover:bg-elevated"
                >
                  {agent.name}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>

      {conversation.status !== "BOT" && conversation.channelAiEnabled ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => returnToAiAction(conversation.id))}
          className="btn-ghost text-xs"
          title="Devolver o atendimento para a secretaria IA"
        >
          <Bot size={14} />
        </button>
      ) : null}

      {conversation.status === "ASSIGNED" ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => returnToQueueAction(conversation.id))}
          className="btn-ghost text-xs"
          title="Devolver para a fila"
        >
          <Clock size={14} />
        </button>
      ) : null}

      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => resolveAction(conversation.id))}
        className="btn-secondary text-xs"
      >
        Encerrar
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------

function MessageThread({
  messages,
  contactName,
}: {
  messages: MessageRow[];
  contactName: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    const lastId = messages.at(-1)?.id ?? null;
    if (lastId === lastIdRef.current) return;
    lastIdRef.current = lastId;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  return (
    <div className="scroll-anchor-bottom min-h-0 flex-1 space-y-2 overflow-y-auto bg-bg px-4 py-4">
      {messages.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted">
          Nenhuma mensagem trocada com {contactName} ainda.
        </p>
      ) : (
        messages.map((message) => <MessageBubble key={message.id} message={message} />)
      )}
      <div ref={endRef} />
    </div>
  );
}

function MessageBubble({ message }: { message: MessageRow }) {
  const time = new Date(message.createdAt).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (message.senderType === "SYSTEM") {
    return (
      <div className="flex justify-center py-1">
        <span className="rounded-full bg-elevated px-3 py-1 text-[11px] text-muted">
          {message.content}
        </span>
      </div>
    );
  }

  const outbound = message.direction === "OUTBOUND";

  return (
    <div className={cn("flex", outbound ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[68%] rounded-xl px-3 py-2 text-sm leading-relaxed",
          message.isInternal
            ? "border border-amber-500/40 bg-amber-500/10 text-ink"
            : outbound
              ? "bg-brand text-brand-ink"
              : "border border-line bg-surface text-ink",
        )}
      >
        {message.isInternal ? (
          <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
            <Lock size={10} />
            Nota interna · {message.senderName ?? "equipe"}
          </p>
        ) : outbound ? (
          <p
            className={cn(
              "mb-0.5 text-[10px] font-medium",
              message.senderType === "AI" ? "opacity-80" : "opacity-70",
            )}
          >
            {message.senderType === "AI" ? "🤖 Secretaria IA" : (message.senderName ?? "Atendente")}
          </p>
        ) : null}

        <MediaBlock message={message} outbound={outbound} />

        {showContent(message) ? (
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        ) : null}

        <TranscriptBlock message={message} outbound={outbound} />

        <p
          className={cn(
            "mt-1 flex items-center justify-end gap-1 text-[10px]",
            outbound && !message.isInternal ? "text-brand-ink/70" : "text-muted",
          )}
        >
          {time}
          {outbound && !message.isInternal ? <StatusIcon status={message.status} /> : null}
        </p>

        {message.status === "FAILED" && message.failureReason ? (
          <p className="mt-1 flex items-start gap-1 text-[10px] text-red-200">
            <AlertCircle size={11} className="mt-px shrink-0" />
            {message.failureReason}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/// O rotulo cru ("[audio recebido]") so aparece quando nao ha nada melhor:
/// com o player na tela e a transcricao logo abaixo, ele vira ruido.
function showContent(message: MessageRow): boolean {
  if (message.mediaStatus === "NONE") return true;
  return !/^\[(imagem|audio|mensagem de voz|video|documento|figurinha|arquivo)/i.test(
    message.content.trim(),
  );
}

function MediaBlock({ message, outbound }: { message: MessageRow; outbound: boolean }) {
  if (message.mediaStatus === "NONE") return null;

  // Ainda baixando: mostramos o espaco reservado para o atendente entender
  // que existe um arquivo a caminho, em vez de ver a mensagem vazia.
  if (message.mediaStatus === "PENDING" && !message.mediaUrl) {
    return (
      <p className="mb-1.5 flex items-center gap-1.5 text-xs opacity-80">
        <Loader2 size={12} className="animate-spin" />
        Recebendo {mediaNoun(message.type)}...
      </p>
    );
  }

  if (!message.mediaUrl) {
    return (
      <p className="mb-1.5 flex items-center gap-1.5 text-xs opacity-80">
        <FileWarning size={12} />
        {mediaNoun(message.type)} indisponivel
      </p>
    );
  }

  if (message.type === "IMAGE" || message.type === "STICKER") {
    return (
      <a href={message.mediaUrl} target="_blank" rel="noreferrer" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={message.mediaUrl}
          alt={message.content}
          className="mb-1.5 max-h-64 rounded-lg object-cover"
        />
      </a>
    );
  }

  if (message.type === "AUDIO") {
    return (
      <audio
        controls
        preload="metadata"
        src={message.mediaUrl}
        className="mb-1.5 h-9 w-full min-w-56 max-w-72"
      />
    );
  }

  if (message.type === "VIDEO") {
    return (
      <video controls preload="metadata" src={message.mediaUrl} className="mb-1.5 max-h-64 rounded-lg" />
    );
  }

  return (
    <a
      href={`${message.mediaUrl}?download=1`}
      className={cn(
        "mb-1.5 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs transition",
        outbound ? "bg-black/15 hover:bg-black/25" : "bg-elevated hover:bg-line",
      )}
    >
      <FileText size={16} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate font-medium">
        {message.mediaFileName ?? "documento"}
      </span>
      {message.mediaSizeBytes ? (
        <span className="shrink-0 opacity-70">{formatBytes(message.mediaSizeBytes)}</span>
      ) : null}
    </a>
  );
}

/// A transcricao fica visivel para o atendente: quem assume no meio precisa
/// saber o que foi dito no audio sem ter que ouvir tudo de novo.
function TranscriptBlock({ message, outbound }: { message: MessageRow; outbound: boolean }) {
  if (message.mediaStatus === "READY" && message.transcript) {
    return (
      <div
        className={cn(
          "mt-1.5 rounded-lg px-2.5 py-2 text-xs leading-relaxed",
          outbound ? "bg-black/15" : "bg-elevated",
        )}
      >
        <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide opacity-70">
          <Sparkles size={9} />
          {message.type === "AUDIO" || message.type === "VIDEO"
            ? "Transcricao"
            : message.type === "DOCUMENT"
              ? "Conteudo lido"
              : "Leitura da imagem"}
        </p>
        <p className="whitespace-pre-wrap break-words">{message.transcript}</p>
      </div>
    );
  }

  if (message.mediaStatus === "PENDING") {
    return (
      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] opacity-70">
        <Loader2 size={10} className="animate-spin" />
        Interpretando {mediaNoun(message.type)}...
      </p>
    );
  }

  if (message.mediaStatus === "FAILED") {
    return (
      <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
        <FileWarning size={11} className="mt-px shrink-0" />
        Nao foi possivel interpretar: {message.mediaError ?? "erro desconhecido"}
      </p>
    );
  }

  return null;
}

function mediaNoun(type: string): string {
  switch (type) {
    case "AUDIO":
      return "o audio";
    case "IMAGE":
    case "STICKER":
      return "a imagem";
    case "VIDEO":
      return "o video";
    case "DOCUMENT":
      return "o documento";
    default:
      return "o arquivo";
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function StatusIcon({ status }: { status: MessageStatus }) {
  switch (status) {
    case "PENDING":
      return <Clock size={11} />;
    case "SENT":
      return <Check size={11} />;
    case "DELIVERED":
      return <CheckCheck size={11} />;
    case "READ":
      return <CheckCheck size={11} className="text-sky-300" />;
    case "FAILED":
      return <AlertCircle size={11} className="text-red-300" />;
  }
}

// ---------------------------------------------------------------------------

function Composer({
  conversationId,
  status,
}: {
  conversationId: string;
  status: ConversationStatus;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [internal, setInternal] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const submit = (formData: FormData) => {
    startTransition(async () => {
      const result = await sendAgentMessage({}, formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      setError(null);
      formRef.current?.reset();
    });
  };

  return (
    <form
      ref={formRef}
      action={submit}
      className="border-t border-line bg-surface px-4 py-3"
      onKeyDown={(event) => {
        // Enter envia, Shift+Enter quebra linha — como em qualquer messenger.
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          const form = event.currentTarget;
          if (!pending) form.requestSubmit();
        }
      }}
    >
      <input type="hidden" name="conversationId" value={conversationId} />
      {internal ? <input type="hidden" name="isInternal" value="on" /> : null}

      {status === "BOT" && !internal ? (
        <p className="mb-2 flex items-center gap-1.5 text-[11px] text-muted">
          <Bot size={12} />
          A secretaria IA esta conduzindo. Ao enviar, voce assume o atendimento.
        </p>
      ) : null}

      {error ? <p className="mb-2 text-xs text-red-500">{error}</p> : null}

      <div className="flex items-end gap-2">
        <textarea
          name="content"
          rows={2}
          required
          placeholder={internal ? "Nota interna (o cliente nao ve)" : "Escreva sua mensagem..."}
          className={cn("input resize-none py-2", internal && "border-amber-500/50 bg-amber-500/5")}
        />
        <button type="submit" disabled={pending} className="btn-primary h-10 px-3">
          <Send size={16} />
        </button>
      </div>

      <label className="mt-2 flex w-fit cursor-pointer items-center gap-1.5 text-[11px] text-muted">
        <input
          type="checkbox"
          checked={internal}
          onChange={(event) => setInternal(event.target.checked)}
          className="accent-amber-500"
        />
        <Lock size={11} />
        Nota interna
      </label>
    </form>
  );
}

// ---------------------------------------------------------------------------

function ContactPanel({
  conversation,
  tags,
  pending,
  run,
}: {
  conversation: ConversationDetail;
  tags: Array<{ id: string; name: string; color: string }>;
  pending: boolean;
  run: (action: () => Promise<ActionState>) => void;
}) {
  const { contact } = conversation;

  return (
    <aside className="hidden w-64 shrink-0 flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-4 xl:flex">
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Contato</h3>
        <dl className="space-y-2 text-sm">
          <Field label="Nome" value={contact.name} />
          <Field label="Telefone" value={contact.phone ? formatPhone(contact.phone) : null} />
          <Field label="E-mail" value={contact.email} />
          <Field label="ID no canal" value={contact.externalId} mono />
        </dl>
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          <TagIcon size={12} />
          Etiquetas
        </h3>
        {tags.length === 0 ? (
          <p className="text-xs text-muted">
            Nenhuma etiqueta criada. Cadastre em Configuracoes.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => {
              const active = conversation.tagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => toggleTagAction(conversation.id, tag.id))}
                  className={cn(
                    "badge border transition",
                    active ? "text-white" : "border-line text-muted hover:bg-elevated",
                  )}
                  style={active ? { backgroundColor: tag.color, borderColor: tag.color } : undefined}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {conversation.aiSummary ? (
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            Resumo da IA
          </h3>
          <p className="rounded-lg bg-elevated p-2.5 text-xs leading-relaxed text-ink">
            {conversation.aiSummary}
          </p>
        </div>
      ) : null}

      {contact.notes ? (
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            Anotacoes
          </h3>
          <p className="whitespace-pre-wrap rounded-lg bg-elevated p-2.5 text-xs leading-relaxed text-ink">
            {contact.notes}
          </p>
        </div>
      ) : null}
    </aside>
  );
}

function Field({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className={cn("break-words text-ink", mono ? "font-mono text-[11px]" : "text-sm")}>
        {value || <span className="text-muted">—</span>}
      </dd>
    </div>
  );
}
