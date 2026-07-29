import { redirect } from "next/navigation";
import type { UserRole } from "@prisma/client";
import { auth } from "./auth";

export type Actor = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  companyId: string | null;
  companyName: string | null;
};

export async function currentActor(): Promise<Actor | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  return {
    id: session.user.id,
    name: session.user.name ?? "",
    email: session.user.email ?? "",
    role: session.user.role,
    companyId: session.user.companyId,
    companyName: session.user.companyName,
  };
}

export async function requireActor(): Promise<Actor> {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  return actor;
}

/// Ator preso a um tenant. Todo acesso a dados de dominio passa por aqui, e o
/// `companyId` devolvido e o unico que deve ir para as queries.
export async function requireCompanyActor(): Promise<Actor & { companyId: string }> {
  const actor = await requireActor();
  if (actor.role === "SUPERADMIN" || !actor.companyId) redirect("/admin");
  return actor as Actor & { companyId: string };
}

export async function requireSuperAdmin(): Promise<Actor> {
  const actor = await requireActor();
  if (actor.role !== "SUPERADMIN") redirect("/inbox");
  return actor;
}

const RANK: Record<UserRole, number> = {
  AGENT: 1,
  ADMIN: 2,
  OWNER: 3,
  SUPERADMIN: 4,
};

export function hasAtLeast(role: UserRole, minimum: UserRole): boolean {
  return RANK[role] >= RANK[minimum];
}

/// Versao para server actions: lanca em vez de redirecionar, para o erro
/// virar mensagem no formulario.
export async function assertCompanyActor(minimum: UserRole = "AGENT") {
  const actor = await currentActor();
  if (!actor) throw new Error("Sessao expirada. Faca login novamente.");
  if (!actor.companyId) throw new Error("Esta acao exige um usuario vinculado a uma empresa.");
  if (!hasAtLeast(actor.role, minimum)) {
    throw new Error("Voce nao tem permissao para executar esta acao.");
  }
  return actor as Actor & { companyId: string };
}

export async function assertSuperAdmin() {
  const actor = await currentActor();
  if (!actor || actor.role !== "SUPERADMIN") {
    throw new Error("Acao restrita ao administrador da plataforma.");
  }
  return actor;
}
