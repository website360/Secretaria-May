import "dotenv/config";

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const PLANS = [
  {
    slug: "starter",
    name: "Starter",
    description: "Para quem esta comecando: um numero e um atendente.",
    priceCents: 9700,
    maxUsers: 2,
    maxChannels: 1,
    maxMonthlyMessages: 2000,
    maxKnowledgeItems: 30,
    allowedChannels: ["EVOLUTION_GO", "EVOLUTION", "ZAPI"] as const,
    sortOrder: 1,
  },
  {
    slug: "pro",
    name: "Pro",
    description: "Equipe pequena com WhatsApp e Instagram.",
    priceCents: 24700,
    maxUsers: 5,
    maxChannels: 3,
    maxMonthlyMessages: 10000,
    maxKnowledgeItems: 150,
    allowedChannels: ["EVOLUTION_GO", "EVOLUTION", "ZAPI", "INSTAGRAM"] as const,
    sortOrder: 2,
  },
  {
    slug: "business",
    name: "Business",
    description: "Multiatendimento completo, incluindo a API Oficial da Meta.",
    priceCents: 59700,
    maxUsers: 15,
    maxChannels: 10,
    maxMonthlyMessages: 50000,
    maxKnowledgeItems: 500,
    allowedChannels: [] as const, // vazio = todos os canais
    sortOrder: 3,
  },
  {
    slug: "enterprise",
    name: "Enterprise",
    description: "Sem limites. Negociado caso a caso.",
    priceCents: 0,
    maxUsers: -1,
    maxChannels: -1,
    maxMonthlyMessages: -1,
    maxKnowledgeItems: -1,
    allowedChannels: [] as const,
    sortOrder: 4,
  },
];

async function main() {
  console.log("→ Criando planos...");
  for (const plan of PLANS) {
    await prisma.plan.upsert({
      where: { slug: plan.slug },
      create: { ...plan, allowedChannels: [...plan.allowedChannels] },
      update: {
        name: plan.name,
        description: plan.description,
        priceCents: plan.priceCents,
        maxUsers: plan.maxUsers,
        maxChannels: plan.maxChannels,
        maxMonthlyMessages: plan.maxMonthlyMessages,
        maxKnowledgeItems: plan.maxKnowledgeItems,
        allowedChannels: [...plan.allowedChannels],
        sortOrder: plan.sortOrder,
      },
    });
  }

  const email = (process.env.SUPERADMIN_EMAIL ?? "admin@secretaria.ia").toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD ?? "admin123";

  console.log(`→ Criando superadmin (${email})...`);
  await prisma.user.upsert({
    where: { email },
    create: {
      email,
      name: "Administrador da Plataforma",
      passwordHash: await bcrypt.hash(password, 10),
      role: "SUPERADMIN",
      companyId: null,
    },
    update: { role: "SUPERADMIN" },
  });

  // Empresa de demonstracao, util para abrir o inbox e ver a interface antes
  // de conectar qualquer canal de verdade.
  const demoEmail = "demo@empresa.com.br";
  const existingDemo = await prisma.company.findUnique({ where: { slug: "empresa-demo" } });

  if (!existingDemo) {
    console.log("→ Criando empresa de demonstracao...");
    const proPlan = await prisma.plan.findUniqueOrThrow({ where: { slug: "pro" } });

    const company = await prisma.company.create({
      data: {
        name: "Empresa Demo",
        slug: "empresa-demo",
        email: demoEmail,
        subscription: {
          create: { planId: proPlan.id, status: "TRIALING" },
        },
        aiAgent: {
          create: {
            name: "Sofia",
            businessInfo:
              "A Empresa Demo e uma clinica de estetica em Sao Paulo. Atende de segunda a sexta, das 9h as 18h, e aos sabados das 9h as 13h. Os procedimentos mais procurados sao limpeza de pele, massagem modeladora e depilacao a laser.",
            persona:
              "Voce e cordial, objetiva e acolhedora. Trata o cliente pelo primeiro nome, usa uma linguagem simples e proxima, sem formalidade excessiva. Nunca usa girias.",
            guidelines:
              "Sempre confirme o procedimento desejado antes de falar de agenda. Nunca informe preco sem antes perguntar qual procedimento a pessoa quer. Se o cliente quiser remarcar ou cancelar, transfira para um atendente.",
            greetingMessage: "Oi! Aqui e a Sofia, da Empresa Demo. Como posso te ajudar hoje?",
            businessHours: {
              mon: ["09:00", "18:00"],
              tue: ["09:00", "18:00"],
              wed: ["09:00", "18:00"],
              thu: ["09:00", "18:00"],
              fri: ["09:00", "18:00"],
              sat: ["09:00", "13:00"],
            },
            offHoursMessage:
              "No momento estamos fora do horario de atendimento. Assim que a equipe voltar, retornamos por aqui.",
          },
        },
        knowledgeItems: {
          create: [
            {
              type: "FAQ",
              title: "Horario de funcionamento",
              question: "Que horas voces abrem?",
              content:
                "Atendemos de segunda a sexta das 9h as 18h e aos sabados das 9h as 13h. Nao abrimos aos domingos e feriados.",
              embedding: [],
            },
            {
              type: "FAQ",
              title: "Formas de pagamento",
              question: "Quais formas de pagamento voces aceitam?",
              content:
                "Aceitamos Pix, dinheiro e cartao de credito ou debito. No credito parcelamos em ate 3x sem juros para compras acima de R$ 300.",
              embedding: [],
            },
            {
              type: "TEXT",
              title: "Endereco e estacionamento",
              content:
                "Estamos na Rua das Flores, 123, Vila Mariana, Sao Paulo. Ha estacionamento conveniado no predio ao lado, com 2 horas gratuitas mediante validacao na recepcao.",
              embedding: [],
            },
          ],
        },
        quickReplies: {
          create: [
            { shortcut: "ola", content: "Ola! Sou {{atendente}} e vou continuar seu atendimento a partir de agora." },
            { shortcut: "aguarde", content: "So um instante, ja verifico isso para voce." },
            { shortcut: "obrigado", content: "Obrigado pelo contato! Qualquer coisa, e so chamar por aqui." },
          ],
        },
        tags: {
          create: [
            { name: "Orcamento", color: "#22c55e" },
            { name: "Reclamacao", color: "#ef4444" },
            { name: "Agendamento", color: "#6366f1" },
          ],
        },
      },
    });

    await prisma.user.create({
      data: {
        companyId: company.id,
        email: demoEmail,
        name: "Dono da Demo",
        passwordHash: await bcrypt.hash("demo123", 10),
        role: "OWNER",
      },
    });

    await prisma.user.create({
      data: {
        companyId: company.id,
        email: "atendente@empresa.com.br",
        name: "Atendente Demo",
        passwordHash: await bcrypt.hash("demo123", 10),
        role: "AGENT",
      },
    });
  }

  console.log("\n✓ Seed concluido.\n");
  console.log(`  Superadmin: ${email} / ${password}`);
  console.log(`  Empresa:    ${demoEmail} / demo123`);
  console.log(`  Atendente:  atendente@empresa.com.br / demo123\n`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
