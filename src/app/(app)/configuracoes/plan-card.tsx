import type { PlanSnapshot } from "@/lib/plan";

const STATUS_LABELS: Record<string, string> = {
  TRIALING: "Em avaliacao",
  ACTIVE: "Ativo",
  PAST_DUE: "Pagamento pendente",
  CANCELED: "Cancelado",
};

export function PlanCard({ snapshot }: { snapshot: PlanSnapshot }) {
  const rows = [
    { label: "Usuarios", used: snapshot.usage.users, limit: snapshot.limits.maxUsers },
    { label: "Canais", used: snapshot.usage.channels, limit: snapshot.limits.maxChannels },
    {
      label: "Mensagens no mes",
      used: snapshot.usage.monthlyMessages,
      limit: snapshot.limits.maxMonthlyMessages,
    },
    {
      label: "Itens de treinamento",
      used: snapshot.usage.knowledgeItems,
      limit: snapshot.limits.maxKnowledgeItems,
    },
  ];

  return (
    <section className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Plano {snapshot.planName}</h2>
          <p className="mt-0.5 text-xs text-muted">
            {STATUS_LABELS[snapshot.status] ?? snapshot.status}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {rows.map((row) => {
          const unlimited = row.limit < 0;
          const pct = unlimited ? 0 : Math.min(100, Math.round((row.used / Math.max(1, row.limit)) * 100));
          return (
            <div key={row.label}>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-muted">{row.label}</span>
                <span className="font-medium text-ink">
                  {row.used}
                  {unlimited ? "" : ` / ${row.limit}`}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-elevated">
                <div
                  className={
                    pct >= 90 ? "h-full bg-red-500" : pct >= 70 ? "h-full bg-amber-500" : "h-full bg-brand"
                  }
                  style={{ width: unlimited ? "8%" : `${Math.max(3, pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-4 text-xs text-muted">
        A cobranca automatica ainda nao esta habilitada nesta versao. Para mudar de plano, fale com
        o suporte.
      </p>
    </section>
  );
}
