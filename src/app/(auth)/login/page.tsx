import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot } from "lucide-react";
import { currentActor } from "@/lib/guards";
import { getLoginBranding } from "@/lib/branding";
import { LoginForm } from "./login-form";

export const metadata = { title: "Entrar — Secretaria IA" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ registered?: string }>;
}) {
  const actor = await currentActor();
  if (actor) redirect(actor.role === "SUPERADMIN" ? "/admin" : "/inbox");

  const [{ registered }, branding] = await Promise.all([searchParams, getLoginBranding()]);

  return (
    <>
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-brand-ink">
          <Bot size={24} />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Bom te ver por aqui</h1>
        <p className="mt-1.5 text-sm text-muted">
          Acesse o painel da {branding.brandName} para atender e configurar.
        </p>
      </div>

      {registered ? (
        <p className="mb-5 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400">
          Conta criada. Faca login para continuar.
        </p>
      ) : null}

      <LoginForm />

      <p className="mt-8 text-center text-sm text-muted">
        Ainda nao tem conta?{" "}
        <Link href="/registrar" className="font-medium text-brand hover:underline">
          Cadastre sua empresa
        </Link>
      </p>
    </>
  );
}
