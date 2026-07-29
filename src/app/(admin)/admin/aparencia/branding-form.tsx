"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { Film, Image as ImageIcon, Sparkles, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LoginBranding, LoginMediaType } from "@/lib/branding";
import { FormMessage, SubmitButton } from "@/components/ui";
import { removeLoginMedia, saveLoginBranding, type BrandingState } from "./actions";

const MEDIA_OPTIONS: Array<{
  value: LoginMediaType;
  label: string;
  help: string;
  icon: React.ReactNode;
}> = [
  {
    value: "gradient",
    label: "Gradiente",
    help: "Fundo gerado por CSS, sem arquivo. Carrega instantaneo.",
    icon: <Sparkles size={16} />,
  },
  {
    value: "image",
    label: "Imagem",
    help: "JPG, PNG, WebP ou AVIF. Ideal em formato retrato.",
    icon: <ImageIcon size={16} />,
  },
  {
    value: "video",
    label: "Video",
    help: "MP4 ou WebM. Roda mudo, em loop e sem controles.",
    icon: <Film size={16} />,
  },
];

export function BrandingForm({ branding }: { branding: LoginBranding }) {
  const [state, action] = useActionState<BrandingState, FormData>(saveLoginBranding, {});
  const [mediaType, setMediaType] = useState<LoginMediaType>(branding.mediaType);
  const [overlay, setOverlay] = useState(branding.overlay);
  const [fileName, setFileName] = useState<string | null>(null);
  const [removeFeedback, setRemoveFeedback] = useState<BrandingState>({});
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const hasMedia = Boolean(branding.mediaUrl);

  return (
    <form action={action} className="space-y-4">
      <section className="card p-5">
        <h2 className="text-sm font-semibold text-ink">Fundo do painel</h2>
        <p className="mt-0.5 text-xs text-muted">
          O bloco grande a esquerda da tela de login.
        </p>

        <input type="hidden" name="mediaType" value={mediaType} />

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {MEDIA_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setMediaType(option.value)}
              className={cn(
                "rounded-lg border p-3 text-left transition",
                mediaType === option.value
                  ? "border-brand bg-brand/5"
                  : "border-line hover:bg-elevated",
              )}
            >
              <span className="flex items-center gap-2 text-sm font-medium text-ink">
                {option.icon}
                {option.label}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-muted">{option.help}</span>
            </button>
          ))}
        </div>

        {mediaType !== "gradient" ? (
          <div className="mt-4 space-y-3">
            <div>
              <span className="label">
                {mediaType === "video" ? "Arquivo de video" : "Arquivo de imagem"}
              </span>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line px-4 py-6 text-left transition hover:bg-elevated"
              >
                <Upload size={18} className="shrink-0 text-muted" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">
                    {fileName ?? (hasMedia ? "Trocar o arquivo atual" : "Escolher arquivo")}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {mediaType === "video"
                      ? "MP4 ou WebM, ate 20 MB. Prefira 10-15 segundos em loop."
                      : "JPG, PNG, WebP ou AVIF, ate 20 MB."}
                  </span>
                </span>
              </button>

              <input
                ref={fileRef}
                type="file"
                name="media"
                accept={
                  mediaType === "video"
                    ? "video/mp4,video/webm"
                    : "image/jpeg,image/png,image/webp,image/avif"
                }
                onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
                className="hidden"
              />

              {hasMedia && !fileName ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (confirm("Remover o arquivo e voltar ao fundo padrao?")) {
                      startTransition(async () => setRemoveFeedback(await removeLoginMedia()));
                    }
                  }}
                  className="btn-ghost mt-2 text-xs text-red-500 hover:bg-red-500/10"
                >
                  Remover arquivo atual
                </button>
              ) : null}
            </div>

            <div>
              <label htmlFor="overlay" className="label">
                Escurecimento: {overlay}%
              </label>
              <input
                id="overlay"
                name="overlay"
                type="range"
                min={0}
                max={90}
                step={5}
                value={overlay}
                onChange={(event) => setOverlay(Number(event.target.value))}
                className="w-full accent-brand"
              />
              <p className="hint">
                Um veu escuro sobre a midia. Aumente se o texto ficar dificil de ler em cima de uma
                imagem clara.
              </p>
            </div>
          </div>
        ) : (
          <input type="hidden" name="overlay" value={overlay} />
        )}

        <FormMessage state={removeFeedback} />
      </section>

      <section className="card space-y-4 p-5">
        <div>
          <h2 className="text-sm font-semibold text-ink">Textos</h2>
          <p className="mt-0.5 text-xs text-muted">O que aparece por cima do fundo.</p>
        </div>

        <div>
          <label htmlFor="brandName" className="label">
            Nome da marca
          </label>
          <input
            id="brandName"
            name="brandName"
            defaultValue={branding.brandName}
            required
            className="input"
          />
          <p className="hint">Aparece no topo do painel e no rodape da tela de login.</p>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="headline" className="label">
              Titulo — primeira linha
            </label>
            <input
              id="headline"
              name="headline"
              defaultValue={branding.headline}
              className="input"
              placeholder="Atendimento que nao dorme."
            />
          </div>

          <div>
            <label htmlFor="headlineAccent" className="label">
              Titulo — segunda linha
            </label>
            <input
              id="headlineAccent"
              name="headlineAccent"
              defaultValue={branding.headlineAccent}
              className="input"
              placeholder="Conversa que parece humana."
            />
            <p className="hint">Sai destacada na cor da marca. Deixe vazio para uma linha so.</p>
          </div>
        </div>

        <div>
          <label htmlFor="description" className="label">
            Descricao
          </label>
          <textarea
            id="description"
            name="description"
            defaultValue={branding.description}
            className="textarea"
            placeholder="Uma ou duas frases sobre o que a plataforma faz."
          />
        </div>
      </section>

      <FormMessage state={state} />

      <div className="flex justify-end">
        <SubmitButton pendingLabel="Enviando...">Salvar aparencia</SubmitButton>
      </div>
    </form>
  );
}
