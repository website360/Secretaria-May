"use client";

import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { FormMessage, SubmitButton } from "@/components/ui";
import { registerCompany, type RegisterState } from "./actions";

type PlanOption = {
  slug: string;
  name: string;
  description: string | null;
  price: string;
  maxUsers: number;
  maxChannels: number;
};

export function RegisterForm({ plans }: { plans: PlanOption[] }) {
  const [state, action] = useActionState<RegisterState, FormData>(registerCompany, {});
  const [selected, setSelected] = useState(plans[0]?.slug ?? "");

  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="companyName" className="label">
          Nome da empresa
        </label>
        <input id="companyName" name="companyName" required className="input" placeholder="Minha Empresa Ltda" />
      </div>

      <div>
        <label htmlFor="name" className="label">
          Seu nome
        </label>
        <input id="name" name="name" required className="input" placeholder="Maria Silva" />
      </div>

      <div>
        <label htmlFor="email" className="label">
          E-mail
        </label>
        <input id="email" name="email" type="email" required className="input" placeholder="voce@empresa.com.br" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="password" className="label">
            Senha
          </label>
          <input id="password" name="password" type="password" required minLength={8} className="input" />
        </div>
        <div>
          <label htmlFor="confirmPassword" className="label">
            Confirmar
          </label>
          <input id="confirmPassword" name="confirmPassword" type="password" required className="input" />
        </div>
      </div>

      <div>
        <span className="label">Plano</span>
        <input type="hidden" name="planSlug" value={selected} />
        <div className="space-y-2">
          {plans.map((plan) => (
            <button
              key={plan.slug}
              type="button"
              onClick={() => setSelected(plan.slug)}
              className={cn(
                "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition",
                selected === plan.slug
                  ? "border-brand bg-brand/5"
                  : "border-line hover:bg-elevated",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                  selected === plan.slug ? "border-brand bg-brand text-brand-ink" : "border-line",
                )}
              >
                {selected === plan.slug ? <Check size={11} strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{plan.name}</span>
                  <span className="text-xs text-muted">{plan.price}</span>
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                  {limitLabel(plan.maxUsers, "usuario")} · {limitLabel(plan.maxChannels, "canal", "canais")}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <FormMessage state={state} />

      <SubmitButton className="w-full" pendingLabel="Criando conta...">
        Criar conta
      </SubmitButton>

      <p className="text-center text-xs leading-relaxed text-muted">
        A cobranca ainda nao esta ativa nesta versao. Voce comeca em periodo de avaliacao.
      </p>
    </form>
  );
}

function limitLabel(value: number, singular: string, plural = `${singular}s`): string {
  if (value < 0) return `${plural} ilimitados`;
  return `${value} ${value === 1 ? singular : plural}`;
}
