"use client";

import { useActionState } from "react";
import type { PricingConfig } from "@/lib/cost";
import { FormMessage, SubmitButton } from "@/components/ui";
import { savePricing, type PricingState } from "./actions";

export function PricingForm({ pricing }: { pricing: PricingConfig }) {
  const [state, action] = useActionState<PricingState, FormData>(savePricing, {});

  return (
    <form action={action} className="card space-y-4 p-5">
      <div>
        <h2 className="text-sm font-semibold text-ink">Tabela de precos</h2>
        <p className="mt-0.5 text-xs text-muted">
          Os valores da OpenAI mudam com o tempo e variam por modelo. Confira em{" "}
          <a
            href="https://openai.com/api/pricing"
            target="_blank"
            rel="noreferrer"
            className="text-brand hover:underline"
          >
            openai.com/api/pricing
          </a>{" "}
          e mantenha esta tabela alinhada, senao o custo do painel fica errado.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Field
          name="inputPerMillion"
          label="Entrada (USD por 1M tokens)"
          value={pricing.inputPerMillion}
          hint="Modelo de conversa. O prompt do sistema domina este numero."
        />
        <Field
          name="outputPerMillion"
          label="Saida (USD por 1M tokens)"
          value={pricing.outputPerMillion}
          hint="As respostas sao curtas, entao pesa pouco no total."
        />
        <Field
          name="transcriptionPerMinute"
          label="Transcricao (USD por minuto)"
          value={pricing.transcriptionPerMinute}
          step={0.0001}
          hint="Cobrada por minuto de audio, nao por token."
        />
        <Field
          name="embeddingPerMillion"
          label="Embeddings (USD por 1M tokens)"
          value={pricing.embeddingPerMillion}
          hint="Indexacao do treinamento. Custo praticamente irrelevante."
        />
        <Field
          name="usdToBrl"
          label="Cotacao do dolar"
          value={pricing.usdToBrl}
          step={0.01}
          hint="Usada so para exibir os valores em real."
        />
      </div>

      <FormMessage state={state} />

      <div className="flex justify-end">
        <SubmitButton>Salvar precos</SubmitButton>
      </div>
    </form>
  );
}

function Field({
  name,
  label,
  value,
  hint,
  step = 0.01,
}: {
  name: string;
  label: string;
  value: number;
  hint?: string;
  step?: number;
}) {
  return (
    <div>
      <label htmlFor={name} className="label">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type="number"
        step={step}
        min={0}
        defaultValue={value}
        required
        className="input"
      />
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}
