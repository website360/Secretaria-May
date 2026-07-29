import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "./prisma";
import type { UserRole } from "@prisma/client";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
      companyId: string | null;
      companyName: string | null;
    } & DefaultSession["user"];
  }

  interface User {
    role: UserRole;
    companyId: string | null;
    companyName: string | null;
  }
}

// `next-auth/jwt` apenas reexporta `@auth/core/jwt`; a augmentation precisa
// mirar o modulo de origem, senao o TS nao encontra a interface.
declare module "@auth/core/jwt" {
  interface JWT {
    uid: string;
    role: UserRole;
    companyId: string | null;
    companyName: string | null;
  }
}

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "E-mail", type: "email" },
        password: { label: "Senha", type: "password" },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email.toLowerCase().trim() },
          include: { company: { select: { id: true, name: true, isActive: true } } },
        });
        if (!user || !user.isActive) return null;
        // Empresa desativada bloqueia o acesso de todo mundo dela.
        if (user.company && !user.company.isActive) return null;

        const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!ok) return null;

        await prisma.user.update({
          where: { id: user.id },
          data: { lastSeenAt: new Date() },
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.avatarUrl,
          role: user.role,
          companyId: user.companyId,
          companyName: user.company?.name ?? null,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user?.id) {
        token.uid = String(user.id);
        token.role = user.role;
        token.companyId = user.companyId;
        token.companyName = user.companyName;
      }
      // Em "update" relemos o papel: promover/rebaixar um usuario precisa
      // valer sem exigir novo login.
      if (trigger === "update" && token.uid) {
        const fresh = await prisma.user.findUnique({
          where: { id: token.uid },
          include: { company: { select: { name: true } } },
        });
        if (fresh) {
          token.role = fresh.role;
          token.companyId = fresh.companyId;
          token.companyName = fresh.company?.name ?? null;
        }
      }
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.uid;
      session.user.role = token.role;
      session.user.companyId = token.companyId;
      session.user.companyName = token.companyName;
      return session;
    },
  },
});
