"use client";

import { useActionState, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ChannelType } from "@prisma/client";
import { cn, formatCents } from "@/lib/utils";
import { FormMessage, SubmitButton } from "@/components/ui";
import { deletePlan, savePlan, type AdminState } from "../actions";

type PlanRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  priceCents: number;
  maxUsers: number;
  maxChannels: number;
  maxMonthlyMessages: number;
  maxKnowledgeItems: number;
  allowedChannels: ChannelType[];
  isActive: boolean;
  sortOrder: number;
  subscriberCount: number;
};

const CHANNEL_LABELS: Record<ChannelType, string> = {
  EVOLUTION_GO: "Evolution Go",
  EVOLUTION: "Evolution API",
  ZAPI: "Z-API",
  META_WHATSAPP: "WhatsApp Oficial",
  INSTAGRAM: "Instagram Direct",
};

export function PlansManager({ plans }: { plans: PlanRow[] }) {
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => setCreating((value) => !value)}
        className={creating ? "btn-secondary" : "btn-primary"}
      >
        <Plus size={15} />
        Novo plano
      </button>

      {creating ? <PlanForm onDone={() => setCreating(false)} /> : null}

      <div className="space-y-3">
        {plans.map((plan) => (
          <PlanCard key={plan.id} plan={plan} />
        ))}
      </div>
    </div>
  );
}

function PlanCard({ plan }: { plan: PlanRow }) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<AdminState>({});

  return (
    <div className={cn("card overflow-hidden", !plan.isActive && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium text-ink">{plan.name}</p>
            <code className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted">
              {plan.slug}
            </code>
            {!plan.isActive ? (
              <span className="badge bg-muted/15 text-muted">Inativo</span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted">
            {plan.priceCents > 0 ? `${formatCents(plan.priceCents)}/mes` : "Sob consulta"} ·{" "}
            {limitLabel(plan.maxUsers, "usuario")} · {limitLabel(plan.maxChannels, "canal", "canais")} ·{" "}
            {limitLabel(plan.maxMonthlyMessages, "mensagem", "mensagens")}/mes ·{" "}
            {plan.subscriberCount} assinante(s)
          </p>
        </div>

        <button type="button" onClick={() => setEditing((value) => !value)} className="btn-ghost text-xs">
          {editing ? "Fechar" : "Editar"}
        </button>

        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (confirm(`Remover o plano "${plan.name}"?`)) {
              startTransition(async () => setFeedback(await deletePlan(plan.id)));
            }
          }}
          className="rounded-lg p-1.5 text-muted transition hover:bg-red-500/10 hover:text-red-500"
          title="Remover plano"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {feedback.error ? (
        <p className="border-t border-line bg-red-500/10 px-4 py-2 text-xs text-red-600 dark:text-red-400">
          {feedback.error}
        </p>
      ) : null}

      {editing ? (
        <div className="border-t border-line bg-elevated p-4">
          <PlanForm plan={plan} onDone={() => setEditing(false)} />
        </div>
      ) : null}
    </div>
  );
}

function PlanForm({ plan, onDone }: { plan?: PlanRow; onDone: () => void }) {
  const [state, action] = useActionState<AdminState, FormData>(savePlan, {});

  return (
    <form action={action} className={cn("space-y-4", !plan && "card p-5")}>
      {plan ? <input type="hidden" name="id" value={plan.id} /> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label text-xs">Nome</label>
          <input name="name" defaultValue={plan?.name} required className="input" />
        </div>
        <div>
          <label className="label text-xs">Identificador</label>
          <input
            name="slug"
            defaultValue={plan?.slug}
            required
            className="input font-mono"
            placeholder="pro"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label text-xs">Descricao</label>
          <input name="description" defaultValue={plan?.description ?? ""} className="input" />
        </div>
        <div>
          <label className="label text-xs">Preco (em centavos)</label>
          <input
            name="priceCents"
            type="number"
            min={0}
            defaultValue={plan?.priceCents ?? 0}
            className="input"
          />
          <p className="hint">9700 = R$ 97,00. Use 0 para "sob consulta".</p>
        </div>
        <div>
          <label className="label text-xs">Ordem de exibicao</label>
          <input
            name="sortOrder"
            type="number"
            min={0}
            defaultValue={plan?.sortOrder ?? 0}
            className="input"
          />
        </div>
      </div>

      <div>
        <p className="label text-xs">Limites — use -1 para ilimitado</p>
        <div className="grid gap-3 sm:grid-cols-4">
          <LimitField name="maxUsers" label="Usuarios" value={plan?.maxUsers ?? 1} />
          <LimitField name="maxChannels" label="Canais" value={plan?.maxChannels ?? 1} />
          <LimitField
            name="maxMonthlyMessages"
            label="Mensagens/mes"
            value={plan?.maxMonthlyMessages ?? 1000}
          />
          <LimitField
            name="maxKnowledgeItems"
            label="Itens de treino"
            value={plan?.maxKnowledgeItems ?? 50}
          />
        </div>
      </div>

      <div>
        <p className="label text-xs">Canais liberados</p>
        <div className="flex flex-wrap gap-3">
          {(Object.keys(CHANNEL_LABELS) as ChannelType[]).map((type) => (
            <label key={type} className="flex items-center gap-1.5 text-xs text-ink">
              <input
                type="checkbox"
                name={`channel_${type}`}
                defaultChecked={plan?.allowedChannels.includes(type) ?? false}
                className="h-4 w-4 accent-brand"
              />
              {CHANNEL_LABELS[type]}
            </label>
          ))}
        </div>
        <p className="hint">Se nenhum for marcado, o plano libera todos os canais.</p>
      </div>

      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          name="isActive"
          defaultChecked={plan?.isActive ?? true}
          className="h-4 w-4 accent-brand"
        />
        Plano ativo (aparece no cadastro de novas empresas)
      </label>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost text-xs">
          Cancelar
        </button>
        <SubmitButton className="text-xs">Salvar plano</SubmitButton>
      </div>
    </form>
  );
}

function LimitField({ name, label, value }: { name: string; label: string; value: number }) {
  return (
    <div>
      <label className="label text-xs">{label}</label>
      <input name={name} type="number" min={-1} defaultValue={value} required className="input" />
    </div>
  );
}

function limitLabel(value: number, singular: string, plural = `${singular}s`): string {
  if (value < 0) return `${plural} ilimitados`;
  return `${value} ${value === 1 ? singular : plural}`;
}
