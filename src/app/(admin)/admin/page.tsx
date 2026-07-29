import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/guards";
import { currentPeriod } from "@/lib/plan";
import { CompaniesTable } from "./companies-table";

export const metadata = { title: "Empresas — Painel da Plataforma" };
export const dynamic = "force-dynamic";

export default async function AdminHome() {
  await requireSuperAdmin();

  const period = currentPeriod();

  const [companies, plans, totals] = await Promise.all([
    prisma.company.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        subscription: { include: { plan: { select: { id: true, name: true } } } },
        usageCounters: { where: { period }, take: 1 },
        users: {
          where: { role: "OWNER" },
          take: 1,
          select: { id: true, name: true, email: true },
        },
        _count: { select: { users: true, channels: true, conversations: true } },
      },
    }),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    Promise.all([
      prisma.company.count(),
      prisma.conversation.count(),
      prisma.message.count({ where: { senderType: "AI" } }),
    ]),
  ]);

  const [companyCount, conversationCount, aiMessageCount] = totals;

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Empresas</h1>
        <p className="page-subtitle">Todos os clientes da plataforma.</p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Empresas" value={companyCount} />
            <StatCard label="Atendimentos" value={conversationCount} />
            <StatCard label="Respostas da IA" value={aiMessageCount} />
          </div>

          <CompaniesTable
            plans={plans}
            companies={companies.map((company) => {
              const counter = company.usageCounters[0];
              return {
                id: company.id,
                name: company.name,
                slug: company.slug,
                isActive: company.isActive,
                createdAt: company.createdAt.toISOString(),
                planId: company.subscription?.plan.id ?? null,
                planName: company.subscription?.plan.name ?? "Sem plano",
                subscriptionStatus: company.subscription?.status ?? "—",
                owner: company.users[0] ?? null,
                userCount: company._count.users,
                channelCount: company._count.channels,
                conversationCount: company._count.conversations,
                monthlyMessages: (counter?.messagesIn ?? 0) + (counter?.messagesOut ?? 0),
                aiReplies: counter?.aiReplies ?? 0,
                aiTokens: (counter?.aiTokensIn ?? 0) + (counter?.aiTokensOut ?? 0),
              };
            })}
          />
        </div>
      </div>
    </>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-ink">
        {value.toLocaleString("pt-BR")}
      </p>
    </div>
  );
}
