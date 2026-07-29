"use client";

import { useActionState, useState, useTransition } from "react";
import { CheckCircle2, PlugZap, XCircle } from "lucide-react";
import { FormMessage, SubmitButton } from "@/components/ui";
import {
  removeEvolutionGoSettings, saveEvolutionGoSettings, testStoredEvolutionGo, type AdminState,
} from "../actions";

export function EvolutionGoForm({
  hasServer,
  maskedKey,
  baseUrl,
}: {
  hasServer: boolean;
  maskedKey: string;
  baseUrl: string;
}) {
  const [state, action] = useActionState<AdminState, FormData>(saveEvolutionGoSettings, {});
  const [removeFeedback, setRemoveFeedback] = useState<AdminState>({});
  const [testFeedback, setTestFeedback] = useState<AdminState>({});
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex items-start gap-3">
          {hasServer ? (
            <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-500" />
          ) : (
            <XCircle size={20} className="mt-0.5 shrink-0 text-amber-500" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink">
              {hasServer ? "Servidor de WhatsApp conectado" : "Servidor de WhatsApp nao configurado"}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {hasServer ? (
                <>
                  <code className="font-mono">{baseUrl}</code> · chave{" "}
                  <code className="font-mono">{maskedKey}</code>. As empresas criam o canal e leem o
                  QR code sem ver nada disto.
                </>
              ) : (
                "Enquanto nao houver servidor, as empresas nao conseguem conectar WhatsApp por QR code. Os canais de API oficial nao dependem daqui."
              )}
            </p>
          </div>

          {hasServer ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                startTransition(async () => setTestFeedback(await testStoredEvolutionGo()))
              }
              className="btn-secondary shrink-0 text-xs"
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
        <h2 className="text-sm font-semibold text-ink">WhatsApp por QR code (Evolution Go)</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="evoBaseUrl" className="label">
              URL do servidor
            </label>
            <input
              id="evoBaseUrl"
              name="baseUrl"
              defaultValue={baseUrl}
              required
              className="input font-mono"
              placeholder="https://evolution.suaempresa.com.br"
            />
            <p className="hint">Sem barra no final. A porta padrao da Evolution Go e 8080.</p>
          </div>

          <div>
            <label htmlFor="evoApiKey" className="label">
              GLOBAL_API_KEY
            </label>
            <input
              id="evoApiKey"
              name="apiKey"
              type="password"
              className="input font-mono"
              placeholder={hasServer ? "Deixe em branco para manter a chave atual" : "..."}
              autoComplete="off"
            />
            <p className="hint">
              A mesma do <code className="font-mono">.env</code> do servidor. Guardada criptografada
              e nunca exposta as empresas.
            </p>
          </div>
        </div>

        <FormMessage state={state} />

        <div className="flex items-center justify-between gap-3">
          {hasServer ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (
                  confirm(
                    "Remover o servidor de WhatsApp? Nenhuma empresa vai conseguir conectar um numero novo por QR code.",
                  )
                ) {
                  startTransition(async () =>
                    setRemoveFeedback(await removeEvolutionGoSettings()),
                  );
                }
              }}
              className="btn-ghost text-xs text-red-500 hover:bg-red-500/10"
            >
              Remover servidor
            </button>
          ) : (
            <span />
          )}
          <SubmitButton pendingLabel="Testando...">Salvar e testar</SubmitButton>
        </div>

        <FormMessage state={removeFeedback} />
      </form>
    </div>
  );
}
