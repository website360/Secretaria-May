import { SessionProvider } from "next-auth/react";
import { BookOpen, Bot, Inbox, Plug, Settings, Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireCompanyActor } from "@/lib/guards";
import { Sidebar, type NavItem } from "@/components/shell";

const ROLE_LABELS: Record<string, string> = {
  OWNER: "Proprietario",
  ADMIN: "Administrador",
  AGENT: "Atendente",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireCompanyActor();

  const pending = await prisma.conversation.count({
    where: { companyId: actor.companyId, status: "QUEUED" },
  });

  const items: NavItem[] = [
    { href: "/inbox", label: "Atendimento", icon: <Inbox size={17} />, badge: pending },
    { href: "/ia", label: "Secretaria IA", icon: <Bot size={17} /> },
    { href: "/treinamento", label: "Treinamento", icon: <BookOpen size={17} /> },
    { href: "/canais", label: "Canais", icon: <Plug size={17} /> },
    { href: "/contatos", label: "Contatos", icon: <Users size={17} /> },
    { href: "/configuracoes", label: "Configuracoes", icon: <Settings size={17} /> },
  ];

  return (
    <SessionProvider>
      <div className="flex h-screen overflow-hidden bg-bg">
        <Sidebar
          items={items}
          brandLabel={actor.companyName ?? "Minha empresa"}
          brandSublabel="Secretaria IA"
          user={{
            name: actor.name,
            email: actor.email,
            roleLabel: ROLE_LABELS[actor.role] ?? actor.role,
          }}
        />
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">{children}</main>
      </div>
    </SessionProvider>
  );
}
