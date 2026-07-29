"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/// Mantem a pagina do inbox sincronizada com o servidor.
///
/// Em vez de espelhar o estado no cliente, escutamos o SSE e pedimos um
/// refresh do Server Component. O servidor continua sendo a unica fonte de
/// verdade — o que evita divergencia quando dois atendentes mexem na mesma
/// conversa ao mesmo tempo.
export function RealtimeRefresher() {
  const router = useRouter();
  const pendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    // Eventos chegam em rajada (mensagem + conversa atualizada). Agrupamos
    // para nao disparar varios refresh seguidos.
    const scheduleRefresh = () => {
      if (pendingRef.current) clearTimeout(pendingRef.current);
      pendingRef.current = setTimeout(() => router.refresh(), 250);
    };

    const connect = () => {
      if (closed) return;
      source = new EventSource("/api/realtime");
      source.onmessage = scheduleRefresh;
      source.onerror = () => {
        source?.close();
        source = null;
        // O EventSource reconecta sozinho, mas so quando o erro e de rede.
        // Fechamos e reabrimos para cobrir 401 apos expiracao de sessao.
        if (!closed) reconnectTimer = setTimeout(connect, 5000);
      };
    };

    connect();

    // Rede caiu e voltou, ou aba ficou em segundo plano: sincroniza na volta.
    const onVisible = () => {
      if (document.visibilityState === "visible") scheduleRefresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (pendingRef.current) clearTimeout(pendingRef.current);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      source?.close();
    };
  }, [router]);

  return null;
}
