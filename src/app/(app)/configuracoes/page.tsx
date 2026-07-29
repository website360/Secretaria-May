import { prisma } from "@/lib/prisma";
import { hasAtLeast, requireCompanyActor } from "@/lib/guards";
import { getPlanSnapshot } from "@/lib/plan";
import { CompanyForm } from "./company-form";
import { UsersSection } from "./users-section";
import { TagsSection } from "./tags-section";
import { PlanCard } from "./plan-card";

export const metadata = { title: "Configuracoes — Secretaria IA" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const actor = await requireCompanyActor();
  const canEdit = hasAtLeast(actor.role, "ADMIN");

  const [company, users, tags, quickReplies, snapshot] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: actor.companyId } }),
    prisma.user.findMany({
      where: { companyId: actor.companyId },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        lastSeenAt: true,
      },
    }),
    prisma.tag.findMany({ where: { companyId: actor.companyId }, orderBy: { name: "asc" } }),
    prisma.quickReply.findMany({
      where: { companyId: actor.companyId },
      orderBy: { shortcut: "asc" },
    }),
    getPlanSnapshot(actor.companyId),
  ]);

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Configuracoes</h1>
        <p className="page-subtitle">Dados da empresa, equipe, plano e ferramentas do inbox.</p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="space-y-4">
          {snapshot ? <PlanCard snapshot={snapshot} /> : null}

          <CompanyForm
            canEdit={canEdit}
            defaults={{
              name: company.name,
              document: company.document ?? "",
              phone: company.phone ?? "",
              email: company.email ?? "",
              timezone: company.timezone,
            }}
          />

          <UsersSection
            canEdit={canEdit}
            isOwner={actor.role === "OWNER"}
            currentUserId={actor.id}
            users={users.map((user) => ({
              ...user,
              lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
            }))}
            atLimit={
              snapshot
                ? snapshot.limits.maxUsers >= 0 &&
                  snapshot.usage.users >= snapshot.limits.maxUsers
                : false
            }
          />

          <TagsSection canEdit={canEdit} tags={tags} quickReplies={quickReplies} />
        </div>
      </div>
    </>
  );
}
