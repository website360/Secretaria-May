import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { currentActor } from "@/lib/guards";
import { formatCents } from "@/lib/utils";
import { RegisterForm } from "./register-form";

export const metadata = { title: "Criar conta — Secretaria IA" };

export default async function RegisterPage() {
  const actor = await currentActor();
  if (actor) redirect(actor.role === "SUPERADMIN" ? "/admin" : "/inbox");

  const plans = await prisma.plan.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
  });

  return (
    <>
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-brand-ink">
          <Bot size={24} />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Crie sua conta</h1>
        <p className="mt-1.5 text-sm text-muted">14 dias para testar, sem cartao de credito.</p>
      </div>

      <RegisterForm
        plans={plans.map((plan) => ({
          slug: plan.slug,
          name: plan.name,
          description: plan.description,
          price: plan.priceCents > 0 ? `${formatCents(plan.priceCents)}/mes` : "Sob consulta",
          maxUsers: plan.maxUsers,
          maxChannels: plan.maxChannels,
        }))}
      />

      <p className="mt-8 text-center text-sm text-muted">
        Ja tem conta?{" "}
        <Link href="/login" className="font-medium text-brand hover:underline">
          Entrar
        </Link>
      </p>
    </>
  );
}
