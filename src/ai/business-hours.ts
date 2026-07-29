import { z } from "zod";

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type DayKey = (typeof DAY_KEYS)[number];

export const DAY_LABELS: Record<DayKey, string> = {
  sun: "Domingo",
  mon: "Segunda",
  tue: "Terca",
  wed: "Quarta",
  thu: "Quinta",
  fri: "Sexta",
  sat: "Sabado",
};

const timeRange = z.tuple([
  z.string().regex(/^\d{2}:\d{2}$/),
  z.string().regex(/^\d{2}:\d{2}$/),
]);

/// { "mon": ["08:00","18:00"], ... }. Dia ausente = fechado.
export const businessHoursSchema = z.record(z.enum(DAY_KEYS), timeRange);
export type BusinessHours = z.infer<typeof businessHoursSchema>;

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  mon: ["08:00", "18:00"],
  tue: ["08:00", "18:00"],
  wed: ["08:00", "18:00"],
  thu: ["08:00", "18:00"],
  fri: ["08:00", "18:00"],
};

export function parseBusinessHours(raw: unknown): BusinessHours | null {
  if (!raw) return null;
  const parsed = businessHoursSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/// Sem horario configurado, tratamos como sempre aberto: e o comportamento
/// menos surpreendente para quem ainda nao mexeu nessa tela.
export function isWithinBusinessHours(
  hours: BusinessHours | null,
  timezone: string,
  now = new Date(),
): boolean {
  if (!hours || Object.keys(hours).length === 0) return true;

  const { day, minutes } = localParts(now, timezone);
  const range = hours[day];
  if (!range) return false;

  const [start, end] = range.map(toMinutes);
  // Faixa que cruza a meia-noite (ex.: 22:00 as 02:00).
  if (end < start) return minutes >= start || minutes < end;
  return minutes >= start && minutes < end;
}

function toMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

function localParts(date: Date, timezone: string): { day: DayKey; minutes: number } {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone || "America/Sao_Paulo",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");

  const map: Record<string, DayKey> = {
    Sun: "sun", Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat",
  };

  return { day: map[weekday] ?? "mon", minutes: hour * 60 + minute };
}

export function describeBusinessHours(hours: BusinessHours | null): string {
  if (!hours || Object.keys(hours).length === 0) return "Atendimento humano 24 horas.";
  return DAY_KEYS.filter((day) => hours[day])
    .map((day) => `${DAY_LABELS[day]}: ${hours[day]![0]} as ${hours[day]![1]}`)
    .join(" | ");
}

export { DAY_KEYS };
