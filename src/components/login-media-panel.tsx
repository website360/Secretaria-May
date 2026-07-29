import { cn } from "@/lib/utils";
import type { LoginBranding } from "@/lib/branding";

/// Painel de marca da tela de login.
///
/// Renderiza gradiente, imagem ou video conforme a configuracao do superadmin.
/// O texto fica sempre por cima, com um veu escuro por baixo para garantir
/// contraste — sem isso, uma foto clara deixaria a headline ilegivel.
///
/// `variant: "preview"` reaproveita exatamente este componente na tela de
/// aparencia, so mudando o enquadramento. Assim a previa nunca diverge do
/// resultado real.
export function LoginMediaPanel({
  branding,
  variant = "login",
}: {
  branding: LoginBranding;
  variant?: "login" | "preview";
}) {
  const preview = variant === "preview";

  return (
    <aside
      className={cn(
        "relative overflow-hidden bg-neutral-950",
        preview
          ? "h-full w-full rounded-xl"
          : "hidden w-1/2 shrink-0 rounded-2xl lg:block",
      )}
    >
      <Media branding={branding} />

      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(to top, rgba(0,0,0,${0.35 + branding.overlay / 140}) 0%, rgba(0,0,0,${branding.overlay / 200}) 55%, rgba(0,0,0,${branding.overlay / 260}) 100%)`,
        }}
      />

      <div
        className={cn(
          "relative flex h-full flex-col justify-between",
          preview ? "p-6" : "p-10 xl:p-12",
        )}
      >
        <p
          className={cn(
            "flex items-center gap-4 font-semibold uppercase tracking-[0.18em] text-white/80",
            preview ? "text-[10px]" : "text-xs",
          )}
        >
          {branding.brandName}
          <span className="h-px w-16 bg-white/25" />
        </p>

        <div className="max-w-xl">
          <h2
            className={cn(
              "font-bold leading-[1.1] tracking-tight text-white",
              preview ? "text-2xl" : "text-4xl xl:text-5xl",
            )}
          >
            {branding.headline}
            {branding.headlineAccent ? (
              <>
                <br />
                <span className="text-brand">{branding.headlineAccent}</span>
              </>
            ) : null}
          </h2>

          {branding.description ? (
            <p
              className={cn(
                "max-w-md whitespace-pre-line leading-relaxed text-white/70",
                preview ? "mt-3 text-xs" : "mt-6 text-sm",
              )}
            >
              {branding.description}
            </p>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

function Media({ branding }: { branding: LoginBranding }) {
  if (branding.mediaType === "image" && branding.mediaUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={branding.mediaUrl}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
      />
    );
  }

  if (branding.mediaType === "video" && branding.mediaUrl) {
    return (
      <video
        // `muted` e `playsInline` sao obrigatorios: sem eles o navegador
        // bloqueia o autoplay e o painel fica preto.
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
      >
        <source src={branding.mediaUrl} type={branding.mediaMime ?? "video/mp4"} />
      </video>
    );
  }

  return <GradientBackdrop />;
}

/// Fundo padrao, usado enquanto ninguem subiu imagem ou video.
/// Puro CSS: nao depende de arquivo nem de rede.
function GradientBackdrop() {
  return (
    <div className="absolute inset-0 bg-neutral-950">
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 90% at 25% 55%, rgb(var(--brand) / 0.55) 0%, rgb(var(--brand) / 0.16) 45%, transparent 72%)",
        }}
      />
      <svg
        className="absolute inset-0 h-full w-full opacity-[0.18]"
        viewBox="0 0 400 600"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {Array.from({ length: 7 }, (_, index) => (
          <path
            key={index}
            d={`M -60 ${170 + index * 62} Q 120 ${60 + index * 62} 460 ${230 + index * 48}`}
            fill="none"
            stroke="white"
            strokeWidth="1"
          />
        ))}
      </svg>
    </div>
  );
}
