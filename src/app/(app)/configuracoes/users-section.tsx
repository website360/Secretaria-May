"use client";

import { useActionState, useState, useTransition } from "react";
import { KeyRound, Plus } from "lucide-react";
import { cn, relativeTime } from "@/lib/utils";
import { Avatar, FormMessage, SubmitButton } from "@/components/ui";
import {
  changeUserRole, inviteUser, resetUserPassword, toggleUserActive, type SettingsState,
} from "./actions";

type UserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  lastSeenAt: string | null;
};

const ROLE_LABELS: Record<string, string> = {
  OWNER: "Proprietario",
  ADMIN: "Administrador",
  AGENT: "Atendente",
};

export function UsersSection({
  users,
  canEdit,
  isOwner,
  currentUserId,
  atLimit,
}: {
  users: UserRow[];
  canEdit: boolean;
  isOwner: boolean;
  currentUserId: string;
  atLimit: boolean;
}) {
  const [inviting, setInviting] = useState(false);

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Equipe</h2>
          <p className="mt-0.5 text-xs text-muted">
            Quem pode entrar no painel e assumir atendimentos.
          </p>
        </div>
        {canEdit ? (
          <button
            type="button"
            disabled={atLimit && !inviting}
            onClick={() => setInviting((value) => !value)}
            className={inviting ? "btn-secondary text-xs" : "btn-primary text-xs"}
            title={atLimit ? "Limite de usuarios do plano atingido" : undefined}
          >
            <Plus size={14} />
            Adicionar
          </button>
        ) : null}
      </div>

      {atLimit ? (
        <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          Voce atingiu o limite de usuarios do seu plano. Desative alguem ou faca upgrade.
        </p>
      ) : null}

      {inviting ? <InviteForm isOwner={isOwner} onDone={() => setInviting(false)} /> : null}

      <div className="mt-4 divide-y divide-line">
        {users.map((user) => (
          <UserRowItem
            key={user.id}
            user={user}
            canEdit={canEdit}
            isOwner={isOwner}
            isSelf={user.id === currentUserId}
          />
        ))}
      </div>
    </section>
  );
}

function InviteForm({ isOwner, onDone }: { isOwner: boolean; onDone: () => void }) {
  const [state, action] = useActionState<SettingsState, FormData>(inviteUser, {});

  return (
    <form action={action} className="mt-4 space-y-3 rounded-lg bg-elevated p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label text-xs">Nome</label>
          <input name="name" required className="input" />
        </div>
        <div>
          <label className="label text-xs">E-mail</label>
          <input name="email" type="email" required className="input" />
        </div>
        <div>
          <label className="label text-xs">Senha inicial</label>
          <input name="password" type="text" required minLength={8} className="input" />
          <p className="hint">Passe esta senha para a pessoa; ela pode troca-la depois.</p>
        </div>
        <div>
          <label className="label text-xs">Papel</label>
          <select name="role" defaultValue="AGENT" className="input">
            <option value="AGENT">Atendente — so o inbox</option>
            <option value="ADMIN">Administrador — configura IA e canais</option>
            {isOwner ? <option value="OWNER">Proprietario — acesso total</option> : null}
          </select>
        </div>
      </div>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost text-xs">
          Cancelar
        </button>
        <SubmitButton className="text-xs">Criar usuario</SubmitButton>
      </div>
    </form>
  );
}

function UserRowItem({
  user,
  canEdit,
  isOwner,
  isSelf,
}: {
  user: UserRow;
  canEdit: boolean;
  isOwner: boolean;
  isSelf: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<SettingsState>({});
  const [resetting, setResetting] = useState(false);

  const run = (action: () => Promise<SettingsState>) =>
    startTransition(async () => setFeedback(await action()));

  // Proprietario so e editavel por outro proprietario.
  const editable = canEdit && !isSelf && (user.role !== "OWNER" || isOwner);

  return (
    <div className={cn("py-3", !user.isActive && "opacity-55")}>
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={user.name} size={34} />

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">
            {user.name}
            {isSelf ? <span className="ml-1.5 text-xs text-muted">(voce)</span> : null}
          </p>
          <p className="truncate text-xs text-muted">
            {user.email}
            {user.lastSeenAt ? ` · visto ha ${relativeTime(user.lastSeenAt)}` : " · nunca acessou"}
          </p>
        </div>

        {editable ? (
          <select
            value={user.role}
            disabled={pending}
            onChange={(event) =>
              run(() => changeUserRole(user.id, event.target.value as "ADMIN" | "AGENT" | "OWNER"))
            }
            className="input w-40 py-1 text-xs"
          >
            <option value="AGENT">Atendente</option>
            <option value="ADMIN">Administrador</option>
            {isOwner ? <option value="OWNER">Proprietario</option> : null}
          </select>
        ) : (
          <span className="badge bg-elevated text-muted">{ROLE_LABELS[user.role] ?? user.role}</span>
        )}

        {editable ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setResetting((value) => !value)}
              className="btn-ghost px-2 py-1.5"
              title="Redefinir senha"
            >
              <KeyRound size={14} />
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => toggleUserActive(user.id))}
              className="btn-ghost text-xs"
            >
              {user.isActive ? "Desativar" : "Reativar"}
            </button>
          </div>
        ) : null}
      </div>

      {feedback.error || feedback.success ? (
        <p
          className={cn(
            "mt-2 text-xs",
            feedback.error ? "text-red-500" : "text-emerald-600 dark:text-emerald-400",
          )}
        >
          {feedback.error ?? feedback.success}
        </p>
      ) : null}

      {resetting && editable ? (
        <ResetPasswordForm userId={user.id} onDone={() => setResetting(false)} />
      ) : null}
    </div>
  );
}

function ResetPasswordForm({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [state, action] = useActionState<SettingsState, FormData>(resetUserPassword, {});

  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2 rounded-lg bg-elevated p-3">
      <input type="hidden" name="userId" value={userId} />
      <div className="min-w-48 flex-1">
        <label className="label text-xs">Nova senha</label>
        <input name="password" type="text" required minLength={8} className="input" />
      </div>
      <SubmitButton className="text-xs">Redefinir</SubmitButton>
      <button type="button" onClick={onDone} className="btn-ghost text-xs">
        Cancelar
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
