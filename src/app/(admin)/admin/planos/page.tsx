import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/guards";
import { PlansManager } from "./plans-manager";

export const metadata = { title: "Planos — Painel da Plataforma" };
export const dynamic = "force-dynamic";

export default async function PlansPage() {
  await requireSuperAdmin();

  const plans = await prisma.plan.findMany({
    orderBy: { sortOrder: "asc" },
    include: { _count: { select: { subscriptions: true } } },
  });

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Planos</h1>
        <p className="page-subtitle">
          Limites aplicados em tempo real: bloqueiam a criacao de usuarios, canais e itens de
          treinamento acima do contratado.
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <PlansManager
          plans={plans.map((plan) => ({
            id: plan.id,
            name: plan.name,
            slug: plan.slug,
            description: plan.description,
            priceCents: plan.priceCents,
            maxUsers: plan.maxUsers,
            maxChannels: plan.maxChannels,
            maxMonthlyMessages: plan.maxMonthlyMessages,
            maxKnowledgeItems: plan.maxKnowledgeItems,
            allowedChannels: plan.allowedChannels,
            isActive: plan.isActive,
            sortOrder: plan.sortOrder,
            subscriberCount: plan._count.subscriptions,
          }))}
        />
      </div>
    </>
  );
}
