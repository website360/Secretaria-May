"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Bot, Check, CheckCircle2, Copy, Plug, Plus, QrCode, RefreshCw, Smartphone, Trash2, X,
} from "lucide-react";
import type { ChannelType } from "@prisma/client";
import { cn } from "@/lib/utils";
import { EmptyState, FormMessage, SubmitButton } from "@/components/ui";
import type { ChannelSummary } from "@/channels/registry";
import {
  connectChannel, createChannel, deleteChannel, disconnectChannel,
  refreshChannelStatus, toggleChannelAi, updateChannelCredentials, type ChannelState,
} from "./actions";

type ProviderOption = {
  type: ChannelType;
  label: string;
  supportsQrCode: boolean;
  credentialFields: Array<{
    key: string;
    label: string;
    placeholder?: string;
    help?: string;
    secret?: boolean;
    optional?: boolean;
  }>;
};

export function ChannelManager({
  channels,
  providers,
  canEdit,
  canDelete,
  atLimit,
}: {
  channels: ChannelSummary[];
  providers: ProviderOption[];
  canEdit: boolean;
  canDelete: boolean;
  atLimit: boolean;
}) {
  const [creating, setCreating] = useState(false);
  /// Canal cujo QR esta aberto. Sobe ate aqui porque o modal e aberto tanto
  /// pelo card quanto logo depois da criacao, e o formulario some junto.
  const [pairing, setPairing] = useState<{ id: string; name: string } | null>(null);

  return (
    <div className="space-y-4">
      {canEdit ? (
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={atLimit}
            onClick={() => setCreating((value) => !value)}
            className={creating ? "btn-secondary" : "btn-primary"}
            title={atLimit ? "Limite de canais do plano atingido" : undefined}
          >
            <Plus size={15} />
            Conectar canal
          </button>
          {atLimit ? (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Limite de canais do seu plano atingido.
            </p>
          ) : null}
        </div>
      ) : null}

      {creating ? (
        <CreateChannelForm
          providers={providers}
          onDone={() => setCreating(false)}
          onCreated={(channel) => {
            setCreating(false);
            setPairing(channel);
          }}
        />
      ) : null}

      {channels.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Plug size={38} />}
            title="Nenhum canal conectado"
            description="Conecte um numero de WhatsApp ou a conta do Instagram para que a secretaria comece a receber mensagens."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {channels.map((channel) => (
            <ChannelCard
              key={channel.id}
              channel={channel}
              canEdit={canEdit}
              canDelete={canDelete}
              onPair={() => setPairing({ id: channel.id, name: channel.name })}
            />
          ))}
        </div>
      )}

      {pairing ? (
        <QrDialog
          channelId={pairing.id}
          channelName={pairing.name}
          onClose={() => setPairing(null)}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function CreateChannelForm({
  providers,
  onDone,
  onCreated,
}: {
  providers: ProviderOption[];
  onDone: () => void;
  onCreated: (channel: { id: string; name: string }) => void;
}) {
  const [state, action] = useActionState<ChannelState, FormData>(createChannel, {});
  const [type, setType] = useState<ChannelType>(providers[0]?.type ?? "EVOLUTION");
  const [name, setName] = useState("");
  const provider = providers.find((item) => item.type === type);
  const notified = useRef<string | null>(null);

  // Canal com QR ja nasce pedindo pareamento: o cliente criou justamente para
  // conectar o WhatsApp, entao a camera abre sozinha em vez de exigir um
  // segundo clique em "Conectar".
  useEffect(() => {
    if (!state.channelId || notified.current === state.channelId) return;
    notified.current = state.channelId;
    if (provider?.supportsQrCode) onCreated({ id: state.channelId, name });
    else onDone();
  }, [state.channelId, provider?.supportsQrCode, name, onCreated, onDone]);

  return (
    <form action={action} className="card space-y-4 p-5">
      <div>
        <span className="label">Tipo de canal</span>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {providers.map((item) => (
            <button
              key={item.type}
              type="button"
              onClick={() => setType(item.type)}
              className={cn(
                "rounded-lg border p-3 text-left text-sm transition",
                type === item.type ? "border-brand bg-brand/5" : "border-line hover:bg-elevated",
              )}
            >
              <span className="block font-medium text-ink">{item.label}</span>
              <span className="mt-0.5 block text-xs text-muted">
                {item.supportsQrCode ? "Conexao por QR code" : "API oficial, sem QR code"}
              </span>
            </button>
          ))}
        </div>
      </div>
      <input type="hidden" name="type" value={type} />

      <div>
        <label htmlFor="name" className="label">
          Nome do canal
        </label>
        <input
          id="name"
          name="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="input"
          placeholder="Ex.: WhatsApp Comercial"
        />
        <p className="hint">Apenas para voce identificar internamente.</p>
      </div>

      {provider && provider.credentialFields.length === 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-line bg-elevated p-4">
          <Smartphone size={18} className="mt-0.5 shrink-0 text-brand" />
          <p className="text-xs text-muted">
            Nao ha nada para preencher. Ao criar o canal, o QR code aparece aqui mesmo — e so
            apontar a camera do celular que tem o WhatsApp.
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {provider?.credentialFields.map((field) => (
          <div key={field.key}>
            <label htmlFor={`cred_${field.key}`} className="label">
              {field.label}
              {field.optional ? <span className="ml-1 text-muted">(opcional)</span> : null}
            </label>
            <input
              id={`cred_${field.key}`}
              name={`cred_${field.key}`}
              type={field.secret ? "password" : "text"}
              required={!field.optional}
              placeholder={field.placeholder}
              className="input"
              autoComplete="off"
            />
            {field.help ? <p className="hint">{field.help}</p> : null}
          </div>
        ))}
      </div>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost">
          Cancelar
        </button>
        <SubmitButton pendingLabel="Criando...">Criar canal</SubmitButton>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------

function ChannelCard({
  channel,
  canEdit,
  canDelete,
  onPair,
}: {
  channel: ChannelSummary;
  canEdit: boolean;
  canDelete: boolean;
  onPair: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<ChannelState>({});
  const [editing, setEditing] = useState(false);

  const run = (action: () => Promise<ChannelState>) =>
    startTransition(async () => setFeedback(await action()));

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium text-ink">{channel.name}</p>
            <StatusBadge status={channel.status} />
            {!channel.aiEnabled ? (
              <span className="badge bg-muted/15 text-muted">IA desligada</span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted">
            {channel.label}
            {channel.externalId ? ` · ${channel.externalId}` : ""}
          </p>
        </div>

        {canEdit ? (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                channel.supportsQrCode ? onPair() : run(() => connectChannel(channel.id))
              }
              className="btn-primary text-xs"
            >
              {channel.supportsQrCode ? <QrCode size={14} /> : <Check size={14} />}
              {channel.supportsQrCode
                ? channel.status === "CONNECTED"
                  ? "Reconectar"
                  : "Conectar"
                : "Validar"}
            </button>

            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => refreshChannelStatus(channel.id))}
              className="btn-ghost px-2 py-1.5"
              title="Atualizar status"
            >
              <RefreshCw size={14} className={cn(pending && "animate-spin")} />
            </button>

            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => toggleChannelAi(channel.id))}
              className="btn-ghost px-2 py-1.5"
              title={channel.aiEnabled ? "Desligar a IA neste canal" : "Ligar a IA neste canal"}
            >
              <Bot size={14} className={cn(!channel.aiEnabled && "opacity-40")} />
            </button>

            <button
              type="button"
              onClick={() => setEditing((value) => !value)}
              className="btn-ghost text-xs"
            >
              Editar
            </button>

            {channel.status === "CONNECTED" ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => disconnectChannel(channel.id))}
                className="btn-ghost text-xs"
              >
                Desconectar
              </button>
            ) : null}

            {canDelete ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (
                    confirm(
                      `Remover o canal "${channel.name}"? Todas as conversas e mensagens dele serao apagadas.`,
                    )
                  ) {
                    run(() => deleteChannel(channel.id));
                  }
                }}
                className="rounded-lg p-1.5 text-muted transition hover:bg-red-500/10 hover:text-red-500"
                title="Remover canal"
              >
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {channel.lastError ? (
        <p className="border-t border-line bg-red-500/10 px-4 py-2 text-xs text-red-600 dark:text-red-400">
          {channel.lastError}
        </p>
      ) : null}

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

      {/* O webhook e assunto de quem cola a URL no painel do provedor. Nos
          canais que a plataforma hospeda, quem registra somos nos. */}
      {channel.credentialFields.length > 0 ? <WebhookRow url={channel.webhookUrl} /> : null}

      {editing && canEdit ? (
        <div className="border-t border-line bg-elevated p-4">
          <EditCredentialsForm channel={channel} onDone={() => setEditing(false)} />
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

/// Intervalo entre uma leitura do QR e a proxima. O codigo gira sozinho no
/// WhatsApp a cada ~40s, entao a tela precisa reler para nao mostrar um QR
/// vencido — e e a mesma chamada que percebe que o cliente ja leu.
const QR_POLL_MS = 5000;

function QrDialog({
  channelId,
  channelName,
  onClose,
}: {
  channelId: string;
  channelName: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [state, setState] = useState<ChannelState>({});
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Encadeado (e nao setInterval) para que uma leitura lenta nunca empilhe
    // chamadas em cima da outra.
    const tick = async () => {
      const result = await connectChannel(channelId);
      if (!alive) return;

      setState(result);

      if (result.status === "CONNECTED") {
        setConnected(true);
        router.refresh();
        return;
      }
      // Erro duro (token invalido, servidor fora): insistir so repete o erro.
      if (result.error) return;

      timer = setTimeout(() => void tick(), QR_POLL_MS);
    };

    // A primeira volta tambem passa pelo timer, e nao sai direto: em
    // desenvolvimento o React monta o efeito, desmonta e monta de novo, e sem
    // esse respiro a primeira montagem ja teria disparado uma conexao paralela
    // — duas para a mesma instancia, cada uma subindo um cliente no servidor.
    timer = setTimeout(() => void tick(), 250);

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [channelId, router]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-sm overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <QrCode size={16} className="shrink-0 text-brand" />
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{channelName}</p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted transition hover:bg-elevated hover:text-ink"
            title="Fechar"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3 px-5 py-6">
          {connected ? (
            <>
              <CheckCircle2 size={44} className="text-emerald-500" />
              <p className="text-sm font-medium text-ink">WhatsApp conectado</p>
              <p className="text-center text-xs text-muted">
                A secretaria ja esta recebendo as mensagens deste numero.
              </p>
              <button type="button" onClick={onClose} className="btn-primary mt-1 text-xs">
                Fechar
              </button>
            </>
          ) : state.error ? (
            <>
              <p className="text-center text-sm text-red-600 dark:text-red-400">{state.error}</p>
              <button type="button" onClick={onClose} className="btn-secondary mt-1 text-xs">
                Fechar
              </button>
            </>
          ) : state.qrCode ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={state.qrCode}
                alt="QR code de conexao"
                className="h-60 w-60 rounded-lg bg-white p-2"
              />
              <ol className="space-y-1 text-xs text-muted">
                <li>1. Abra o WhatsApp no celular</li>
                <li>2. Toque em Aparelhos conectados</li>
                <li>3. Toque em Conectar aparelho</li>
                <li>4. Aponte a camera para esta tela</li>
              </ol>
            </>
          ) : (
            <>
              <div className="flex h-60 w-60 items-center justify-center rounded-lg border border-dashed border-line">
                <RefreshCw size={26} className="animate-spin text-muted" />
              </div>
              <p className="text-center text-xs text-muted">
                {state.success ?? "Preparando o QR code..."}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WebhookRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex items-center gap-2 border-t border-line bg-elevated px-4 py-2.5">
      <span className="shrink-0 text-[11px] font-medium uppercase tracking-wide text-muted">
        Webhook
      </span>
      <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink">{url}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }}
        className="shrink-0 rounded-lg p-1.5 text-muted transition hover:bg-surface hover:text-ink"
        title="Copiar URL do webhook"
      >
        {copied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
      </button>
    </div>
  );
}

function EditCredentialsForm({
  channel,
  onDone,
}: {
  channel: ChannelSummary;
  onDone: () => void;
}) {
  const [state, action] = useActionState<ChannelState, FormData>(updateChannelCredentials, {});

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="channelId" value={channel.id} />

      <div>
        <label className="label text-xs">Nome do canal</label>
        <input name="name" defaultValue={channel.name} className="input" />
      </div>

      <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {channel.credentialFields.map((field) => (
          <div key={field.key}>
            <label className="label text-xs">
              {field.label}
              {field.optional ? <span className="ml-1 text-muted">(opcional)</span> : null}
            </label>
            <input
              name={`cred_${field.key}`}
              type={field.secret ? "password" : "text"}
              defaultValue={channel.credentials[field.key] ?? ""}
              placeholder={field.secret ? "Deixe em branco para manter" : field.placeholder}
              className="input"
              autoComplete="off"
            />
            {field.help ? <p className="hint">{field.help}</p> : null}
          </div>
        ))}
      </div>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost text-xs">
          Cancelar
        </button>
        <SubmitButton className="text-xs">Salvar credenciais</SubmitButton>
      </div>
    </form>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; className: string }> = {
    CONNECTED: {
      label: "Conectado",
      className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    },
    CONNECTING: {
      label: "Conectando",
      className: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
    },
    DISCONNECTED: { label: "Desconectado", className: "bg-muted/15 text-muted" },
    ERROR: { label: "Erro", className: "bg-red-500/15 text-red-600 dark:text-red-400" },
  };
  const item = map[status] ?? map.DISCONNECTED;
  return <span className={cn("badge shrink-0", item.className)}>{item.label}</span>;
}
