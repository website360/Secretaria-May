import Link from "next/link";
import { Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireCompanyActor } from "@/lib/guards";
import { formatPhone, relativeTime } from "@/lib/utils";
import { Avatar, EmptyState } from "@/components/ui";

export const metadata = { title: "Contatos — Secretaria IA" };
export const dynamic = "force-dynamic";

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const actor = await requireCompanyActor();
  const { q } = await searchParams;
  const search = (q ?? "").trim();

  const contacts = await prisma.contact.findMany({
    where: {
      companyId: actor.companyId,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { phone: { contains: search.replace(/\D/g, "") } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: {
      conversations: {
        orderBy: { lastMessageAt: "desc" },
        take: 1,
        select: { id: true, lastMessageAt: true, status: true },
      },
      _count: { select: { conversations: true } },
    },
  });

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Contatos</h1>
        <p className="page-subtitle">Todas as pessoas que ja falaram com a sua empresa.</p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="space-y-4">
          <form className="max-w-sm">
            <input
              name="q"
              defaultValue={search}
              placeholder="Buscar por nome, telefone ou e-mail"
              className="input"
            />
          </form>

          {contacts.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Users size={38} />}
                title={search ? "Nenhum contato encontrado" : "Nenhum contato ainda"}
                description={
                  search
                    ? "Tente outro termo de busca."
                    : "Os contatos aparecem aqui automaticamente conforme as pessoas mandam mensagem."
                }
              />
            </div>
          ) : (
            <div className="card divide-y divide-line overflow-hidden">
              {contacts.map((contact) => {
                const last = contact.conversations[0];
                return (
                  <div key={contact.id} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={contact.name} url={contact.avatarUrl} size={38} />

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {contact.name || formatPhone(contact.phone) || contact.externalId}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {[
                          contact.phone ? formatPhone(contact.phone) : null,
                          contact.email,
                          `${contact._count.conversations} atendimento(s)`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>

                    {last ? (
                      <>
                        <span className="shrink-0 text-xs text-muted">
                          {relativeTime(last.lastMessageAt)}
                        </span>
                        <Link href={`/inbox?f=all&c=${last.id}`} className="btn-secondary text-xs">
                          Abrir
                        </Link>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
