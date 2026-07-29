import { prisma } from "@/lib/prisma";
import { hasAtLeast, requireCompanyActor } from "@/lib/guards";
import { getPlanSnapshot } from "@/lib/plan";
import { KnowledgeManager } from "./knowledge-manager";

export const metadata = { title: "Treinamento — Secretaria IA" };
export const dynamic = "force-dynamic";

export default async function TrainingPage() {
  const actor = await requireCompanyActor();
  const canEdit = hasAtLeast(actor.role, "ADMIN");

  const [items, snapshot] = await Promise.all([
    prisma.knowledgeItem.findMany({
      where: { companyId: actor.companyId },
      orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
      select: {
        id: true,
        type: true,
        title: true,
        question: true,
        content: true,
        isActive: true,
        updatedAt: true,
        contentHash: true,
      },
    }),
    getPlanSnapshot(actor.companyId),
  ]);

  const limit = snapshot?.limits.maxKnowledgeItems ?? 0;
  const used = items.filter((item) => item.isActive).length;

  return (
    <>
      <header className="flex items-start justify-between gap-4 border-b border-line bg-surface px-6 py-4">
        <div>
          <h1 className="page-title">Treinamento</h1>
          <p className="page-subtitle">
            Tudo que a secretaria sabe sobre o seu negocio. Ela responde apenas com base no que
            estiver aqui.
          </p>
        </div>
        <p className="shrink-0 text-sm text-muted">
          {used} {limit < 0 ? "itens" : `de ${limit} itens`}
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <KnowledgeManager
          canEdit={canEdit}
          items={items.map((item) => ({
            id: item.id,
            type: item.type,
            title: item.title,
            question: item.question,
            content: item.content,
            isActive: item.isActive,
            indexed: Boolean(item.contentHash),
            updatedAt: item.updatedAt.toISOString(),
          }))}
        />
      </div>
    </>
  );
}
