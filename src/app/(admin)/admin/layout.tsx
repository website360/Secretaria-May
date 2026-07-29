import { SessionProvider } from "next-auth/react";
import { Building2, KeyRound, LayoutGrid, Palette, Wallet } from "lucide-react";
import { requireSuperAdmin } from "@/lib/guards";
import { Sidebar, type NavItem } from "@/components/shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireSuperAdmin();

  const items: NavItem[] = [
    { href: "/admin", label: "Empresas", icon: <Building2 size={17} /> },
    { href: "/admin/planos", label: "Planos", icon: <LayoutGrid size={17} /> },
    { href: "/admin/custos", label: "Custos", icon: <Wallet size={17} /> },
    { href: "/admin/integracoes", label: "Integracoes", icon: <KeyRound size={17} /> },
    { href: "/admin/aparencia", label: "Aparencia", icon: <Palette size={17} /> },
  ];

  return (
    <SessionProvider>
      <div className="flex h-screen overflow-hidden bg-bg">
        <Sidebar
          items={items}
          brandLabel="Painel da Plataforma"
          brandSublabel="Secretaria IA"
          user={{ name: actor.name, email: actor.email, roleLabel: "Superadmin" }}
        />
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">{children}</main>
      </div>
    </SessionProvider>
  );
}
