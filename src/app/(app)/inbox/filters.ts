export type InboxFilter = "queued" | "mine" | "bot" | "all" | "resolved";

export const FILTERS: ReadonlyArray<{ key: InboxFilter; label: string }> = [
  { key: "queued", label: "Fila" },
  { key: "mine", label: "Meus" },
  { key: "bot", label: "IA" },
  { key: "all", label: "Todos" },
  { key: "resolved", label: "Resolvidos" },
];
