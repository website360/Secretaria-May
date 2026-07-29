"use server";

import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";

const schema = z
  .object({
    companyName: z.string().min(2, "Informe o nome da empresa."),
    name: z.string().min(2, "Informe seu nome."),
    email: z.string().email("E-mail invalido."),
    password: z.string().min(8, "A senha precisa ter ao menos 8 caracteres."),
    confirmPassword: z.string(),
    planSlug: z.string().min(1),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "As senhas nao conferem.",
    path: ["confirmPassword"],
  });

export type RegisterState = { error?: string; success?: string };

/// Autocadastro da empresa. Cria o tenant, o usuario OWNER, a assinatura em
/// trial e a configuracao inicial da secretaria em uma unica transacao.
export async function registerCompany(
  _prev: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  const parsed = schema.safeParse({
    companyName: formData.get("companyName"),
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
    planSlug: formData.get("planSlug"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const data = parsed.data;
  const email = data.email.toLowerCase().trim();

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return { error: "Ja existe uma conta com este e-mail." };

  const plan = await prisma.plan.findFirst({
    where: { slug: data.planSlug, isActive: true },
  });
  if (!plan) return { error: "Plano indisponivel." };

  const slug = await uniqueSlug(slugify(data.companyName) || "empresa");
  const passwordHash = await bcrypt.hash(data.password, 10);

  try {
    await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          name: data.companyName.trim(),
          slug,
          email,
          subscription: {
            create: {
              planId: plan.id,
              status: "TRIALING",
              // Trial de 14 dias. Sem gateway ainda: a data so aparece na UI.
              currentPeriodEnd: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
            },
          },
          aiAgent: {
            create: {
              name: "Secretaria",
              greetingMessage: `Ola! Sou a assistente virtual da ${data.companyName.trim()}. Como posso ajudar?`,
            },
          },
        },
      });

      await tx.user.create({
        data: {
          companyId: company.id,
          name: data.name.trim(),
          email,
          passwordHash,
          role: "OWNER",
        },
      });
    });
  } catch (err) {
    console.error("[registro] falha ao criar empresa", err);
    return { error: "Nao foi possivel concluir o cadastro. Tente novamente." };
  }

  redirect("/login?registered=1");
}

async function uniqueSlug(base: string): Promise<string> {
  let candidate = base;
  let counter = 1;
  while (await prisma.company.findUnique({ where: { slug: candidate }, select: { id: true } })) {
    counter += 1;
    candidate = `${base}-${counter}`;
  }
  return candidate;
}
