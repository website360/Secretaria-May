"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/ui";
import { updateCompany, type SettingsState } from "./actions";

const TIMEZONES = [
  "America/Sao_Paulo",
  "America/Manaus",
  "America/Cuiaba",
  "America/Belem",
  "America/Fortaleza",
  "America/Recife",
  "America/Bahia",
  "America/Rio_Branco",
  "America/Noronha",
];

export function CompanyForm({
  defaults,
  canEdit,
}: {
  defaults: { name: string; document: string; phone: string; email: string; timezone: string };
  canEdit: boolean;
}) {
  const [state, action] = useActionState<SettingsState, FormData>(updateCompany, {});

  return (
    <form action={action} className="card space-y-4 p-5">
      <h2 className="text-sm font-semibold text-ink">Dados da empresa</h2>

      <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <div className="sm:col-span-2 2xl:col-span-4">
          <label htmlFor="name" className="label">
            Nome
          </label>
          <input id="name" name="name" defaultValue={defaults.name} required className="input" />
        </div>

        <div>
          <label htmlFor="document" className="label">
            CNPJ
          </label>
          <input
            id="document"
            name="document"
            defaultValue={defaults.document}
            className="input"
            placeholder="00.000.000/0001-00"
          />
        </div>

        <div>
          <label htmlFor="phone" className="label">
            Telefone
          </label>
          <input id="phone" name="phone" defaultValue={defaults.phone} className="input" />
        </div>

        <div>
          <label htmlFor="email" className="label">
            E-mail de contato
          </label>
          <input
            id="email"
            name="email"
            type="email"
            defaultValue={defaults.email}
            className="input"
          />
        </div>

        <div>
          <label htmlFor="timezone" className="label">
            Fuso horario
          </label>
          <select
            id="timezone"
            name="timezone"
            defaultValue={defaults.timezone}
            className="input"
          >
            {TIMEZONES.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
          <p className="hint">Usado no horario de atendimento da secretaria.</p>
        </div>
      </fieldset>

      <FormMessage state={state} />

      {canEdit ? (
        <div className="flex justify-end">
          <SubmitButton>Salvar</SubmitButton>
        </div>
      ) : null}
    </form>
  );
}
