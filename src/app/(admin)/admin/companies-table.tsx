"use client";

import { useActionState, useState, useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { cn, relativeTime } from "@/lib/utils";
import { FormMessage, SubmitButton } from "@/components/ui";
import {
  changeCompanyPlan, resetCompanyOwnerPassword, toggleCompanyActive, type AdminState,
} from "./actions";

type CompanyRow = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  planId: string | null;
  planName: string;
  subscriptionStatus: string;
  owner: { id: string; name: string; email: string } | null;
  userCount: number;
  channelCount: number;
  conversationCount: number;
  monthlyMessages: number;
  aiReplies: number;
  aiTokens: number;
};

export function CompaniesTable({
  companies,
  plans,
}: {
  companies: CompanyRow[];
  plans: Array<{ id: string; name: string }>;
}) {
  const [search, setSearch] = useState("");

  const filtered = search.trim()
    ? companies.filter((company) =>
        `${company.name} ${company.slug} ${company.owner?.email ?? ""}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      )
    : companies;

  return (
    <div className="space-y-3">
      <input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Buscar empresa por nome ou e-mail do dono"
        className="input max-w-sm"
      />

      <div className="space-y-2">
        {filtered.length === 0 ? (
          <p className="card px-4 py-8 text-center text-sm text-muted">
            Nenhuma empresa encontrada.
          </p>
        ) : (
          filtered.map((company) => (
            <CompanyCard key={company.id} company={company} plans={plans} />
          ))
        )}
      </div>
    </div>
  );
}

function CompanyCard({
  company,
  plans,
}: {
  company: CompanyRow;
  plans: Array<{ id: string; name: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<AdminState>({});

  const run = (action: () => Promise<AdminState>) =>
    startTransition(async () => setFeedback(await action()));

  return (
    <div className={cn("card overflow-hidden", !company.isActive && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronDown
            size={15}
            className={cn("shrink-0 text-muted transition", open && "rotate-180")}
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-ink">{company.name}</span>
            <span className="block truncate text-xs text-muted">
              {company.owner?.email ?? "sem proprietario"} · criada ha{" "}
              {relativeTime(company.createdAt)}
            </span>
          </span>
        </button>

        <span className="badge shrink-0 bg-elevated text-muted">{company.planName}</span>
        {!company.isActive ? (
          <span className="badge shrink-0 bg-red-500/15 text-red-600 dark:text-red-400">
            Desativada
          </span>
        ) : null}

        <select
          value={company.planId ?? ""}
          disabled={pending}
          onChange={(event) => run(() => changeCompanyPlan(company.id, event.target.value))}
          className="input w-36 shrink-0 py-1 text-xs"
        >
          <option value="" disabled>
            Trocar plano
          </option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => toggleCompanyActive(company.id))}
          className="btn-ghost shrink-0 text-xs"
        >
          {company.isActive ? "Desativar" : "Reativar"}
        </button>
      </div>

      {feedback.error || feedback.success ? (
        <p
          className={cn(
            "border-t border-line px-4 py-2 text-xs",
            feedback.error
              ? "bg-red-500/10 text-red-600 dark:text-red-400"
              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
          )}
        >
          {feedback.error ?? feedback.success}
        </p>
      ) : null}

      {open ? (
        <div className="space-y-4 border-t border-line bg-elevated px-4 py-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Usuarios" value={company.userCount} />
            <Stat label="Canais" value={company.channelCount} />
            <Stat label="Atendimentos" value={company.conversationCount} />
            <Stat label="Assinatura" value={company.subscriptionStatus} />
            <Stat label="Mensagens no mes" value={company.monthlyMessages} />
            <Stat label="Respostas da IA" value={company.aiReplies} />
            <Stat label="Tokens no mes" value={company.aiTokens} />
          </dl>

          {company.owner ? (
            <ResetOwnerPassword owner={company.owner} />
          ) : (
            <p className="text-xs text-muted">
              Esta empresa nao tem nenhum usuario com papel de proprietario.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className="text-sm font-medium text-ink">
        {typeof value === "number" ? value.toLocaleString("pt-BR") : value}
      </dd>
    </div>
  );
}

function ResetOwnerPassword({ owner }: { owner: { id: string; name: string; email: string } }) {
  const [state, action] = useActionState<AdminState, FormData>(resetCompanyOwnerPassword, {});

  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="userId" value={owner.id} />
      <div className="min-w-48 flex-1">
        <label className="label text-xs">
          Redefinir senha de {owner.name} ({owner.email})
        </label>
        <input
          name="password"
          type="text"
          minLength={8}
          required
          className="input"
          placeholder="Nova senha (min. 8 caracteres)"
        />
      </div>
      <SubmitButton className="text-xs">Redefinir</SubmitButton>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
