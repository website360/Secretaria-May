import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `next dev` e `next build` compartilham a mesma pasta de saida por padrao.
  // Rodar um build com o servidor de desenvolvimento ligado sobrescreve os
  // assets que ele esta servindo e a pagina abre sem CSS. Definir
  // NEXT_DIST_DIR=.next-build no build mantem os dois isolados.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["bullmq", "ioredis", "@prisma/client", "bcryptjs"],
  experimental: {
    serverActions: {
      // Acomoda o upload do video de fundo do login (limite de 20 MB
      // aplicado em src/app/(admin)/admin/aparencia/actions.ts).
      bodySizeLimit: "24mb",
    },
  },
};

export default nextConfig;
