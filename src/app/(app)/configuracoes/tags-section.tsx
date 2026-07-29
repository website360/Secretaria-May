"use client";

import { useActionState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { FormMessage, SubmitButton } from "@/components/ui";
import {
  createQuickReply, createTag, deleteQuickReply, deleteTag, type SettingsState,
} from "./actions";

export function TagsSection({
  tags,
  quickReplies,
  canEdit,
}: {
  tags: Array<{ id: string; name: string; color: string }>;
  quickReplies: Array<{ id: string; shortcut: string; content: string }>;
  canEdit: boolean;
}) {
  const [tagState, tagAction] = useActionState<SettingsState, FormData>(createTag, {});
  const [replyState, replyAction] = useActionState<SettingsState, FormData>(createQuickReply, {});
  const [, startTransition] = useTransition();

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card p-5">
        <h2 className="text-sm font-semibold text-ink">Etiquetas</h2>
        <p className="mt-0.5 text-xs text-muted">
          Para classificar os atendimentos no inbox.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {tags.length === 0 ? (
            <p className="text-xs text-muted">Nenhuma etiqueta cadastrada.</p>
          ) : (
            tags.map((tag) => (
              <span
                key={tag.id}
                className="badge text-white"
                style={{ backgroundColor: tag.color }}
              >
                {tag.name}
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => startTransition(() => void deleteTag(tag.id))}
                    className="ml-0.5 opacity-70 transition hover:opacity-100"
                    title="Remover etiqueta"
                  >
                    <Trash2 size={11} />
                  </button>
                ) : null}
              </span>
            ))
          )}
        </div>

        {canEdit ? (
          <form action={tagAction} className="mt-4 space-y-2">
            <div className="flex gap-2">
              <input name="tagName" placeholder="Nome da etiqueta" required className="input" />
              <input
                name="tagColor"
                type="color"
                defaultValue="#6366f1"
                className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-line bg-surface p-1"
              />
              <SubmitButton className="shrink-0 text-xs">Criar</SubmitButton>
            </div>
            <FormMessage state={tagState} />
          </form>
        ) : null}
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold text-ink">Respostas rapidas</h2>
        <p className="mt-0.5 text-xs text-muted">
          Textos prontos para a equipe usar no atendimento.
        </p>

        <div className="mt-4 space-y-2">
          {quickReplies.length === 0 ? (
            <p className="text-xs text-muted">Nenhuma resposta cadastrada.</p>
          ) : (
            quickReplies.map((reply) => (
              <div key={reply.id} className="flex items-start gap-2 rounded-lg bg-elevated p-2.5">
                <code className="shrink-0 rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-brand">
                  /{reply.shortcut}
                </code>
                <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink">{reply.content}</p>
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => startTransition(() => void deleteQuickReply(reply.id))}
                    className="shrink-0 rounded p-1 text-muted transition hover:bg-red-500/10 hover:text-red-500"
                    title="Remover"
                  >
                    <Trash2 size={12} />
                  </button>
                ) : null}
              </div>
            ))
          )}
        </div>

        {canEdit ? (
          <form action={replyAction} className="mt-4 space-y-2">
            <input
              name="shortcut"
              placeholder="atalho (ex.: saudacao)"
              required
              className="input"
            />
            <textarea
              name="content"
              placeholder="Texto da resposta"
              required
              rows={2}
              className="textarea"
            />
            <FormMessage state={replyState} />
            <div className="flex justify-end">
              <SubmitButton className="text-xs">Criar resposta</SubmitButton>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
