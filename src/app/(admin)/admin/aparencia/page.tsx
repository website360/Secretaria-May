import { requireSuperAdmin } from "@/lib/guards";
import { getLoginBranding } from "@/lib/branding";
import { LoginMediaPanel } from "@/components/login-media-panel";
import { BrandingForm } from "./branding-form";

export const metadata = { title: "Aparencia — Painel da Plataforma" };
export const dynamic = "force-dynamic";

export default async function AppearancePage() {
  await requireSuperAdmin();
  const branding = await getLoginBranding();

  return (
    <>
      <header className="border-b border-line bg-surface px-6 py-4">
        <h1 className="page-title">Aparencia</h1>
        <p className="page-subtitle">
          O painel de marca da tela de login. Vale para todo mundo que acessa a plataforma.
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <BrandingForm branding={branding} />

          {/* Previa com o mesmo componente que a tela de login usa, para nao
              existir divergencia entre o que se ve aqui e o resultado real. */}
          <div className="2xl:sticky 2xl:top-0 2xl:self-start">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
              Previa
            </p>
            <div className="aspect-[4/5] overflow-hidden rounded-xl border border-line">
              <LoginMediaPanel branding={branding} variant="preview" />
            </div>
            <p className="mt-2 text-xs text-muted">
              A previa mostra apenas o painel esquerdo. Abra{" "}
              <a href="/login" target="_blank" rel="noreferrer" className="text-brand hover:underline">
                /login
              </a>{" "}
              em outra aba para ver a tela inteira.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
