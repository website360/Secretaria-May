"use client";

import { useActionState, useState, useTransition } from "react";
import { CheckCircle2, PlugZap, XCircle } from "lucide-react";
import { FormMessage, SubmitButton } from "@/components/ui";
import {
  removeOpenAiKey, saveOpenAiSettings, testStoredOpenAiKey, type AdminState,
} from "../actions";

export function OpenAiForm({
  hasKey,
  maskedKey,
  defaults,
}: {
  hasKey: boolean;
  maskedKey: string;
  defaults: { orgId: string; baseUrl: string; defaultModel: string; embeddingModel: string };
}) {
  const [state, action] = useActionState<AdminState, FormData>(saveOpenAiSettings, {});
  const [removeFeedback, setRemoveFeedback] = useState<AdminState>({});
  const [testFeedback, setTestFeedback] = useState<AdminState>({});
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex items-start gap-3">
          {hasKey ? (
            <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-500" />
          ) : (
            <XCircle size={20} className="mt-0.5 shrink-0 text-amber-500" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink">
              {hasKey ? "ChatGPT conectado" : "ChatGPT nao configurado"}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {hasKey ? (
                <>
                  Chave ativa: <code className="font-mono">{maskedKey}</code>. Todas as empresas
                  usam esta chave.
                </>
              ) : (
                "Enquanto nao houver chave, a secretaria IA nao responde em nenhuma empresa e os atendimentos vao direto para a fila humana."
              )}
            </p>
          </div>

          {hasKey ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                startTransition(async () => setTestFeedback(await testStoredOpenAiKey()))
              }
              className="btn-secondary shrink-0 text-xs"
              title="Verifica autenticacao e credito sem precisar colar a chave de novo"
            >
              <PlugZap size={14} />
              {pending ? "Testando..." : "Testar agora"}
            </button>
          ) : null}
        </div>

        {testFeedback.error || testFeedback.success ? (
          <div className="mt-3">
            <FormMessage state={testFeedback} />
          </div>
        ) : null}
      </div>

      <form action={action} className="card space-y-4 p-5">
        <h2 className="text-sm font-semibold text-ink">OpenAI</h2>

        <div>
          <label htmlFor="apiKey" className="label">
            API Key
          </label>
          <input
            id="apiKey"
            name="apiKey"
            type="password"
            className="input font-mono"
            placeholder={hasKey ? "Deixe em branco para manter a chave atual" : "sk-..."}
            autoComplete="off"
          />
          <p className="hint">
            A chave e validada contra a OpenAI antes de ser salva, e guardada criptografada com
            AES-256-GCM.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="orgId" className="label">
              Organization ID
              <span className="ml-1 text-muted">(opcional)</span>
            </label>
            <input
              id="orgId"
              name="orgId"
              defaultValue={defaults.orgId}
              className="input font-mono"
              placeholder="org-..."
              autoComplete="off"
            />
          </div>

          <div>
            <label htmlFor="baseUrl" className="label">
              Base URL
              <span className="ml-1 text-muted">(opcional)</span>
            </label>
            <input
              id="baseUrl"
              name="baseUrl"
              defaultValue={defaults.baseUrl}
              className="input font-mono"
              placeholder="https://api.openai.com/v1"
            />
            <p className="hint">Use apenas se voce roteia por um proxy ou gateway.</p>
          </div>

          <div>
            <label htmlFor="defaultModel" className="label">
              Modelo padrao
            </label>
            <input
              id="defaultModel"
              name="defaultModel"
              defaultValue={defaults.defaultModel}
              className="input font-mono"
            />
            <p className="hint">Usado quando a empresa nao escolher um modelo especifico.</p>
          </div>

          <div>
            <label htmlFor="embeddingModel" className="label">
              Modelo de embeddings
            </label>
            <input
              id="embeddingModel"
              name="embeddingModel"
              defaultValue={defaults.embeddingModel}
              className="input font-mono"
            />
            <p className="hint">
              Trocar o modelo exige reindexar as bases de conhecimento existentes.
            </p>
          </div>
        </div>

        <FormMessage state={state} />

        <div className="flex items-center justify-between gap-3">
          {hasKey ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (
                  confirm(
                    "Remover a chave da OpenAI? A secretaria IA vai parar de responder em TODAS as empresas.",
                  )
                ) {
                  startTransition(async () => setRemoveFeedback(await removeOpenAiKey()));
                }
              }}
              className="btn-ghost text-xs text-red-500 hover:bg-red-500/10"
            >
              Remover chave
            </button>
          ) : (
            <span />
          )}
          <SubmitButton pendingLabel="Validando...">Salvar e validar</SubmitButton>
        </div>

        <FormMessage state={removeFeedback} />
      </form>
    </div>
  );
}
