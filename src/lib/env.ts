import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  AUTH_SECRET: z.string().min(1),
  APP_ENCRYPTION_KEY: z.string().min(1),
  APP_URL: z.string().url().default("http://localhost:3000"),
  OPENAI_API_KEY: z.string().optional().default(""),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

let cached: z.infer<typeof schema> | null = null;

/// Le e valida as variaveis de ambiente do servidor. Lazy porque o bundle do
/// Next importa modulos compartilhados tambem no client, onde process.env
/// esta vazio.
export function env() {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(
      `Variaveis de ambiente invalidas ou ausentes: ${missing}. Copie .env.example para .env.`,
    );
  }
  cached = parsed.data;
  return cached;
}
