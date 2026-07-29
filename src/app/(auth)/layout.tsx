import { getLoginBranding } from "@/lib/branding";
import { LoginMediaPanel } from "@/components/login-media-panel";

/// Moldura das telas de autenticacao: painel de marca a esquerda, formulario
/// a direita. Em telas menores o painel some e sobra so o formulario.
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const branding = await getLoginBranding();

  return (
    <div className="flex min-h-screen bg-bg p-0 lg:gap-4 lg:p-4">
      <LoginMediaPanel branding={branding} />

      <main className="flex min-h-screen w-full flex-col lg:min-h-0 lg:w-1/2 lg:rounded-2xl lg:border lg:border-line lg:bg-surface">
        <div className="flex flex-1 items-center justify-center px-5 py-12">
          <div className="w-full max-w-md">{children}</div>
        </div>

        <footer className="pb-6 text-center text-xs text-muted">
          © {branding.brandName} {new Date().getFullYear()}
        </footer>
      </main>
    </div>
  );
}
