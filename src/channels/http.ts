import { ChannelError } from "./types";

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
};

/// Cliente HTTP compartilhado pelos providers: timeout, JSON e uma mensagem de
/// erro que o cliente final consegue entender na tela de canais.
export async function request<T = unknown>(url: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", headers = {}, body, timeoutMs = 20_000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      throw new ChannelError(
        `${method} ${redactUrl(url)} respondeu ${res.status}: ${summarize(parsed)}`,
        parsed,
      );
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof ChannelError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new ChannelError(`Tempo esgotado ao chamar ${redactUrl(url)}.`);
    }
    throw new ChannelError(
      `Falha de conexao com ${redactUrl(url)}: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

/// Tokens costumam vir na query string dos provedores; nao podem vazar em log.
function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const key of ["access_token", "token", "apikey", "api_key"]) {
      if (u.searchParams.has(key)) u.searchParams.set(key, "***");
    }
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

function summarize(payload: unknown): string {
  if (payload === null || payload === undefined) return "sem corpo";
  if (typeof payload === "string") return payload.slice(0, 300);
  const obj = payload as Record<string, unknown>;
  const message =
    (obj.error as Record<string, unknown> | undefined)?.message ??
    obj.message ??
    obj.error ??
    JSON.stringify(payload);
  return String(message).slice(0, 300);
}

export function requiredField(raw: Record<string, string>, key: string, label: string): string {
  const value = (raw[key] ?? "").trim();
  if (!value) throw new ChannelError(`O campo "${label}" e obrigatorio.`);
  return value;
}

export function optionalField(raw: Record<string, string>, key: string): string | undefined {
  const value = (raw[key] ?? "").trim();
  return value || undefined;
}

export function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}
