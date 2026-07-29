import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/guards";
import { currentPeriod } from "@/lib/plan";
import { computeCost, formatBrl, formatUsd } from "@/lib/cost";
import { getPricing } from "@/lib/cost-settings";
import { PricingForm } from "./pricing-form";
import { CostSimulator } from "./cost-simulator";

export const metadata = { title: "Custos — Painel da Plataforma" };
export const dynamic = "force-dynamic";

export default async function CostsPage() {
  await requireSuperAdmin();

  const period = currentPeriod();
  const [pricing, counters] = await Promise.all([
    getPricing(),
    prisma.usageCounter.findMany({
      where: { period },
      include: { company: { select: { name: true } } },
    }),
  ]);

  const totals = counters.reduce(
    (acc, c) => ({
      aiTokensIn: acc.aiTokensIn + c.aiTokensIn,
      aiTokensOut: acc.aiTokensOut + c.aiTokensOut,
      audioSeconds: acc.audioSeconds + c.audioSeconds,
      aiReplies: acc.aiReplies + c.aiReplies,
    }),
    { aiTokensIn: 0, aiTokensOut: 0, audioSeconds: 0, aiReplies: 0 },
  );

  const totalCost = computeCost(totals, pricing);

  const perCompany = counters
    .map((counter) => ({
      name: counter.company.name,
      aiReplies: counter.aiReplies,
      messages: counter.messagesIn + counter.messagesOut,
      audioSeconds: counter.audioSeconds,
      imagesAnalyzed: counter.imagesAnalyzed,
      cost: computeCost(counter, pricing),
    }))
    .sort((a, b) => b.cost.totalUsd - a.cost.totalUsd);

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Custos</h1>
        <p className="page-subtitle">
          Quanto a OpenAI cobra de voce, por empresa, com base no consumo real medido no
          atendimento.
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={`Custo total em ${period}`} value={formatBrl(totalCost.totalBrl)} hint={formatUsd(totalCost.totalUsd)} />
            <Stat label="Respostas da IA" value={totals.aiReplies.toLocaleString("pt-BR")} />
            <Stat
              label="Tokens processados"
              value={(totals.aiTokensIn + totals.aiTokensOut).toLocaleString("pt-BR")}
              hint={`${totals.aiTokensIn.toLocaleString("pt-BR")} entrada`}
            />
            <Stat
              label="Audio transcrito"
              value={`${Math.round(totals.audioSeconds / 60)} min`}
              hint={formatUsd(totalCost.transcriptionUsd)}
            />
          </div>

          <CostSimulator pricing={pricing} />

          <section className="card overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <h2 className="text-sm font-semibold text-ink">Consumo por empresa em {period}</h2>
              <p className="mt-0.5 text-xs text-muted">
                Use como piso na hora de definir a mensalidade de cada cliente.
              </p>
            </div>

            {perCompany.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted">
                Nenhum consumo registrado neste mes ainda.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-muted">
                      <th className="px-5 py-2.5 font-medium">Empresa</th>
                      <th className="px-3 py-2.5 text-right font-medium">Mensagens</th>
                      <th className="px-3 py-2.5 text-right font-medium">Respostas IA</th>
                      <th className="px-3 py-2.5 text-right font-medium">Audio</th>
                      <th className="px-3 py-2.5 text-right font-medium">Imagens</th>
                      <th className="px-5 py-2.5 text-right font-medium">Custo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {perCompany.map((row) => (
                      <tr key={row.name}>
                        <td className="px-5 py-2.5 font-medium text-ink">{row.name}</td>
                        <td className="px-3 py-2.5 text-right text-muted">{row.messages}</td>
                        <td className="px-3 py-2.5 text-right text-muted">{row.aiReplies}</td>
                        <td className="px-3 py-2.5 text-right text-muted">
                          {Math.round(row.audioSeconds / 60)} min
                        </td>
                        <td className="px-3 py-2.5 text-right text-muted">{row.imagesAnalyzed}</td>
                        <td className="px-5 py-2.5 text-right font-medium text-ink">
                          {formatBrl(row.cost.totalBrl)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <PricingForm pricing={pricing} />
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-ink">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
