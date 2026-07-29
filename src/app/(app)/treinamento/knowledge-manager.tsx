"use client";

import { useActionState, useState, useTransition } from "react";
import { BookOpen, ChevronDown, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState, FormMessage, SubmitButton } from "@/components/ui";
import {
  bulkImportFaq, createKnowledgeItem, deleteKnowledgeItem,
  toggleKnowledgeItem, updateKnowledgeItem, type KnowledgeState,
} from "./actions";

type Item = {
  id: string;
  type: string;
  title: string;
  question: string | null;
  content: string;
  isActive: boolean;
  indexed: boolean;
  updatedAt: string;
};

export function KnowledgeManager({ items, canEdit }: { items: Item[]; canEdit: boolean }) {
  const [mode, setMode] = useState<"none" | "single" | "bulk">("none");

  return (
    <div className="space-y-4">
      {canEdit ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode(mode === "single" ? "none" : "single")}
            className={mode === "single" ? "btn-secondary" : "btn-primary"}
          >
            <Plus size={15} />
            Novo item
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === "bulk" ? "none" : "bulk")}
            className="btn-secondary"
          >
            <Upload size={15} />
            Importar FAQ em lote
          </button>
        </div>
      ) : null}

      {mode === "single" ? <CreateForm onDone={() => setMode("none")} /> : null}
      {mode === "bulk" ? <BulkForm onDone={() => setMode("none")} /> : null}

      {items.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<BookOpen size={38} />}
            title="Base de conhecimento vazia"
            description="Cadastre as perguntas frequentes, politicas, precos e tudo que a secretaria precisa saber para atender."
          />
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <ItemCard key={item.id} item={item} canEdit={canEdit} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function CreateForm({ onDone }: { onDone: () => void }) {
  const [state, action] = useActionState<KnowledgeState, FormData>(createKnowledgeItem, {});
  const [type, setType] = useState<"TEXT" | "FAQ">("FAQ");

  return (
    <form action={action} className="card space-y-4 p-5">
      <div className="flex gap-2">
        {(["FAQ", "TEXT"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setType(value)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-medium transition",
              type === value ? "bg-brand text-brand-ink" : "bg-elevated text-muted hover:text-ink",
            )}
          >
            {value === "FAQ" ? "Pergunta e resposta" : "Texto livre"}
          </button>
        ))}
      </div>
      <input type="hidden" name="type" value={type} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label htmlFor="title" className="label">
            Titulo
          </label>
          <input
            id="title"
            name="title"
            required
            className="input"
            placeholder={type === "FAQ" ? "Formas de pagamento" : "Politica de cancelamento"}
          />
          <p className="hint">Serve para voce organizar; nao aparece para o cliente.</p>
        </div>

        {type === "FAQ" ? (
          <div>
            <label htmlFor="question" className="label">
              Pergunta do cliente
            </label>
            <input
              id="question"
              name="question"
              required
              className="input"
              placeholder="Quais formas de pagamento voces aceitam?"
            />
            <p className="hint">Escreva como o cliente perguntaria, com as palavras dele.</p>
          </div>
        ) : null}
      </div>

      <div>
        <label htmlFor="content" className="label">
          {type === "FAQ" ? "Resposta" : "Conteudo"}
        </label>
        <textarea
          id="content"
          name="content"
          required
          className="textarea"
          placeholder="Aceitamos Pix, dinheiro e cartao. No credito parcelamos em ate 3x sem juros."
        />
      </div>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost">
          Cancelar
        </button>
        <SubmitButton>Adicionar</SubmitButton>
      </div>
    </form>
  );
}

function BulkForm({ onDone }: { onDone: () => void }) {
  const [state, action] = useActionState<KnowledgeState, FormData>(bulkImportFaq, {});

  return (
    <form action={action} className="card space-y-4 p-5">
      <div>
        <label htmlFor="bulk" className="label">
          Perguntas e respostas
        </label>
        <textarea
          id="bulk"
          name="bulk"
          required
          rows={10}
          className="textarea font-mono text-xs"
          placeholder={"Que horas voces abrem? | Atendemos de segunda a sexta, das 9h as 18h.\nVoces aceitam Pix? | Sim, aceitamos Pix, dinheiro e cartao."}
        />
        <p className="hint">
          Uma pergunta por linha, separando pergunta e resposta com <code>|</code>.
        </p>
      </div>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost">
          Fechar
        </button>
        <SubmitButton pendingLabel="Importando...">Importar</SubmitButton>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------

function ItemCard({ item, canEdit }: { item: Item; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<KnowledgeState>({});

  const run = (action: () => Promise<KnowledgeState>) =>
    startTransition(async () => setFeedback(await action()));

  return (
    <div className={cn("card overflow-hidden", !item.isActive && "opacity-60")}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronDown
            size={15}
            className={cn("shrink-0 text-muted transition", open && "rotate-180")}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-ink">{item.title}</span>
            <span className="block truncate text-xs text-muted">
              {item.question ?? item.content}
            </span>
          </span>
        </button>

        <span
          className={cn(
            "badge shrink-0",
            item.type === "FAQ"
              ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
              : "bg-violet-500/15 text-violet-600 dark:text-violet-400",
          )}
        >
          {item.type === "FAQ" ? "FAQ" : "Texto"}
        </span>

        {!item.indexed ? (
          <span className="badge shrink-0 bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Loader2 size={10} className="animate-spin" />
            indexando
          </span>
        ) : null}

        {canEdit ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => toggleKnowledgeItem(item.id))}
              className="btn-ghost px-2 py-1 text-xs"
            >
              {item.isActive ? "Desativar" : "Ativar"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm(`Remover "${item.title}" da base de conhecimento?`)) {
                  run(() => deleteKnowledgeItem(item.id));
                }
              }}
              className="rounded-lg p-1.5 text-muted transition hover:bg-red-500/10 hover:text-red-500"
              title="Remover"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ) : null}
      </div>

      {feedback.error ? (
        <p className="border-t border-line bg-red-500/10 px-4 py-2 text-xs text-red-500">
          {feedback.error}
        </p>
      ) : null}

      {open ? (
        <div className="border-t border-line bg-elevated px-4 py-3">
          {editing ? (
            <EditForm item={item} onDone={() => setEditing(false)} />
          ) : (
            <>
              {item.question ? (
                <p className="mb-2 text-xs">
                  <span className="font-semibold text-muted">Pergunta:</span>{" "}
                  <span className="text-ink">{item.question}</span>
                </p>
              ) : null}
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{item.content}</p>
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="btn-secondary mt-3 text-xs"
                >
                  Editar
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function EditForm({ item, onDone }: { item: Item; onDone: () => void }) {
  const [state, action] = useActionState<KnowledgeState, FormData>(updateKnowledgeItem, {});

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="type" value={item.type} />

      <div>
        <label className="label text-xs">Titulo</label>
        <input name="title" defaultValue={item.title} required className="input" />
      </div>

      {item.type === "FAQ" ? (
        <div>
          <label className="label text-xs">Pergunta</label>
          <input name="question" defaultValue={item.question ?? ""} required className="input" />
        </div>
      ) : null}

      <div>
        <label className="label text-xs">{item.type === "FAQ" ? "Resposta" : "Conteudo"}</label>
        <textarea name="content" defaultValue={item.content} required className="textarea" />
      </div>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost text-xs">
          Cancelar
        </button>
        <SubmitButton className="text-xs">Salvar</SubmitButton>
      </div>
    </form>
  );
}
