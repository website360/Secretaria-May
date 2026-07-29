"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertCompanyActor } from "@/lib/guards";
import { assertCanAddUser } from "@/lib/plan";

export type SettingsState = { error?: string; success?: string };

// --- Empresa ---------------------------------------------------------------

export async function updateCompany(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");

    const parsed = z
      .object({
        name: z.string().trim().min(2, "Informe o nome da empresa."),
        document: z.string().trim().max(20).optional(),
        phone: z.string().trim().max(20).optional(),
        email: z.string().email("E-mail invalido.").optional().or(z.literal("")),
        timezone: z.string().min(1),
      })
      .safeParse({
        name: formData.get("name"),
        document: formData.get("document") || undefined,
        phone: formData.get("phone") || undefined,
        email: formData.get("email") || undefined,
        timezone: formData.get("timezone"),
      });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    await prisma.company.update({
      where: { id: actor.companyId },
      data: {
        name: parsed.data.name,
        document: parsed.data.document ?? null,
        phone: parsed.data.phone ?? null,
        email: parsed.data.email || null,
        timezone: parsed.data.timezone,
      },
    });

    revalidatePath("/configuracoes");
    return { success: "Dados da empresa atualizados." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao salvar." };
  }
}

// --- Usuarios --------------------------------------------------------------

export async function inviteUser(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");

    const parsed = z
      .object({
        name: z.string().trim().min(2, "Informe o nome."),
        email: z.string().email("E-mail invalido."),
        password: z.string().min(8, "A senha precisa ter ao menos 8 caracteres."),
        role: z.enum(["ADMIN", "AGENT", "OWNER"]),
      })
      .safeParse({
        name: formData.get("name"),
        email: formData.get("email"),
        password: formData.get("password"),
        role: formData.get("role"),
      });
    if (!parsed.success) return { error: parsed.error.issues[0].message };

    // Somente o proprietario pode criar outro proprietario.
    if (parsed.data.role === "OWNER" && actor.role !== "OWNER") {
      return { error: "Apenas o proprietario pode criar outro proprietario." };
    }

    const email = parsed.data.email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) return { error: "Ja existe um usuario com este e-mail." };

    await assertCanAddUser(actor.companyId);

    await prisma.user.create({
      data: {
        companyId: actor.companyId,
        name: parsed.data.name,
        email,
        passwordHash: await bcrypt.hash(parsed.data.password, 10),
        role: parsed.data.role,
      },
    });

    revalidatePath("/configuracoes");
    return { success: `Usuario criado. Passe o e-mail e a senha para ${parsed.data.name}.` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao criar usuario." };
  }
}

export async function changeUserRole(
  userId: string,
  role: "ADMIN" | "AGENT" | "OWNER",
): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    if (userId === actor.id) return { error: "Voce nao pode alterar o proprio papel." };
    if (role === "OWNER" && actor.role !== "OWNER") {
      return { error: "Apenas o proprietario pode promover outro proprietario." };
    }

    const target = await prisma.user.findFirst({
      where: { id: userId, companyId: actor.companyId },
      select: { role: true },
    });
    if (!target) return { error: "Usuario nao encontrado." };
    if (target.role === "OWNER" && actor.role !== "OWNER") {
      return { error: "Apenas o proprietario pode alterar outro proprietario." };
    }

    await prisma.user.updateMany({
      where: { id: userId, companyId: actor.companyId },
      data: { role },
    });

    revalidatePath("/configuracoes");
    return { success: "Papel atualizado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao atualizar." };
  }
}

export async function toggleUserActive(userId: string): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    if (userId === actor.id) return { error: "Voce nao pode desativar a si mesmo." };

    const target = await prisma.user.findFirst({
      where: { id: userId, companyId: actor.companyId },
      select: { isActive: true, role: true },
    });
    if (!target) return { error: "Usuario nao encontrado." };
    if (target.role === "OWNER" && actor.role !== "OWNER") {
      return { error: "Apenas o proprietario pode desativar outro proprietario." };
    }

    // Reativar consome vaga do plano; desativar sempre pode.
    if (!target.isActive) await assertCanAddUser(actor.companyId);

    await prisma.user.updateMany({
      where: { id: userId, companyId: actor.companyId },
      data: { isActive: !target.isActive },
    });

    revalidatePath("/configuracoes");
    return { success: target.isActive ? "Usuario desativado." : "Usuario reativado." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao alterar." };
  }
}

export async function resetUserPassword(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const userId = String(formData.get("userId") ?? "");
    const password = String(formData.get("password") ?? "");
    if (password.length < 8) return { error: "A senha precisa ter ao menos 8 caracteres." };

    const target = await prisma.user.findFirst({
      where: { id: userId, companyId: actor.companyId },
      select: { role: true },
    });
    if (!target) return { error: "Usuario nao encontrado." };
    if (target.role === "OWNER" && actor.role !== "OWNER") {
      return { error: "Apenas o proprietario pode redefinir a senha de outro proprietario." };
    }

    await prisma.user.updateMany({
      where: { id: userId, companyId: actor.companyId },
      data: { passwordHash: await bcrypt.hash(password, 10) },
    });

    revalidatePath("/configuracoes");
    return { success: "Senha redefinida." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao redefinir." };
  }
}

// --- Etiquetas e respostas rapidas -----------------------------------------

export async function createTag(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const name = String(formData.get("tagName") ?? "").trim();
    const color = String(formData.get("tagColor") ?? "#6366f1");
    if (name.length < 2) return { error: "Informe o nome da etiqueta." };

    const existing = await prisma.tag.findUnique({
      where: { companyId_name: { companyId: actor.companyId, name } },
    });
    if (existing) return { error: "Ja existe uma etiqueta com este nome." };

    await prisma.tag.create({ data: { companyId: actor.companyId, name, color } });
    revalidatePath("/configuracoes");
    return { success: "Etiqueta criada." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao criar etiqueta." };
  }
}

export async function deleteTag(tagId: string): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    await prisma.tag.deleteMany({ where: { id: tagId, companyId: actor.companyId } });
    revalidatePath("/configuracoes");
    return { success: "Etiqueta removida." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}

export async function createQuickReply(
  _prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    const shortcut = String(formData.get("shortcut") ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "");
    const content = String(formData.get("content") ?? "").trim();

    if (!shortcut) return { error: "Informe um atalho (apenas letras, numeros e hifen)." };
    if (content.length < 2) return { error: "Informe o texto da resposta." };

    const existing = await prisma.quickReply.findUnique({
      where: { companyId_shortcut: { companyId: actor.companyId, shortcut } },
    });
    if (existing) return { error: "Ja existe uma resposta com este atalho." };

    await prisma.quickReply.create({ data: { companyId: actor.companyId, shortcut, content } });
    revalidatePath("/configuracoes");
    return { success: "Resposta rapida criada." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao criar." };
  }
}

export async function deleteQuickReply(id: string): Promise<SettingsState> {
  try {
    const actor = await assertCompanyActor("ADMIN");
    await prisma.quickReply.deleteMany({ where: { id, companyId: actor.companyId } });
    revalidatePath("/configuracoes");
    return { success: "Resposta removida." };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Falha ao remover." };
  }
}
