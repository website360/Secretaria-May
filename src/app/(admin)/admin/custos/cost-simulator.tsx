"use client";

import { useState } from "react";
import { Calculator } from "lucide-react";
import { computeCost, formatBrl, type PricingConfig } from "@/lib/cost";

/// Consumo medido no proprio sistema, com o prompt real (persona + regras +
/// horario + 5 trechos de treinamento) que a secretaria monta a cada resposta.
/// O prompt de sistema e reenviado toda vez — por isso a entrada e ~60x maior
/// que a saida.
const MEASURED = {
  inputTokensPerReply: 1650,
  outputTokensPerReply: 30,
};

export function CostSimulator({ pricing }: { pricing: PricingConfig }) {
  const [conversations, setConversations] = useState(400);
  const [repliesPerConversation, setRepliesPerConversation] = useState(5);
  const [audioPercent, setAudioPercent] = useState(20);
  const [audioSeconds, setAudioSeconds] = useState(25);
  const [imagePercent, setImagePercent] = useState(10);
  const [margin, setMargin] = useState(20);

  const replies = conversations * repliesPerConversation;
  const audioCount = Math.round(conversations * (audioPercent / 100));
  const imageCount = Math.round(conversations * (imagePercent / 100));

  // Cada imagem custa uma chamada extra ao modelo de visao: o proprio arquivo
  // vira tokens de entrada (~1200) e a descricao, tokens de saida (~180).
  const imageInputTokens = imageCount * 1200;
  const imageOutputTokens = imageCount * 180;

  const cost = computeCost(
    {
      aiTokensIn: replies * MEASURED.inputTokensPerReply + imageInputTokens,
      aiTokensOut: replies * MEASURED.outputTokensPerReply + imageOutputTokens,
      audioSeconds: audioCount * audioSeconds,
    },
    pricing,
  );

  const suggested = cost.totalBrl * (1 + margin / 100);
  const perConversation = conversations > 0 ? cost.totalBrl / conversations : 0;

  return (
    <section className="card p-5">
      <div className="flex items-start gap-2">
        <Calculator size={18} className="mt-0.5 shrink-0 text-brand" />
        <div>
          <h2 className="text-sm font-semibold text-ink">Simulador por cliente</h2>
          <p className="mt-0.5 text-xs text-muted">
            Estime o custo de um cliente antes de fechar o preco. Os tokens por resposta vem de
            medicao real do prompt do sistema.
          </p>
        </div>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Conversas por mes"
            value={conversations}
            onChange={setConversations}
            min={0}
            max={20000}
            step={50}
            hint="Atendimentos distintos, nao mensagens."
          />
          <Field
            label="Respostas da IA por conversa"
            value={repliesPerConversation}
            onChange={setRepliesPerConversation}
            min={1}
            max={40}
            hint="Quantas vezes a secretaria responde antes de resolver ou transferir."
          />
          <Field
            label="% das conversas com audio"
            value={audioPercent}
            onChange={setAudioPercent}
            min={0}
            max={100}
            hint="No WhatsApp brasileiro costuma ficar entre 15% e 40%."
          />
          <Field
            label="Duracao media do audio (s)"
            value={audioSeconds}
            onChange={setAudioSeconds}
            min={1}
            max={300}
            hint="Mensagem de voz tipica: 15 a 40 segundos."
          />
          <Field
            label="% das conversas com imagem"
            value={imagePercent}
            onChange={setImagePercent}
            min={0}
            max={100}
            hint="Comprovante, print, foto de produto."
          />
          <Field
            label="Margem desejada (%)"
            value={margin}
            onChange={setMargin}
            min={0}
            max={100000}
            step={10}
            hint="Quanto voce quer cobrar acima do custo de IA."
          />
        </div>

        <div className="space-y-3 rounded-xl bg-elevated p-4">
          <Row label="Respostas da IA no mes" value={replies.toLocaleString("pt-BR")} />
          <Row label="Audios transcritos" value={`${audioCount} (${Math.round((audioCount * audioSeconds) / 60)} min)`} />
          <Row label="Imagens lidas" value={String(imageCount)} />

          <div className="border-t border-line pt-3">
            <Row label="Texto (entrada)" value={formatBrl(cost.inputUsd * pricing.usdToBrl)} muted />
            <Row label="Texto (saida)" value={formatBrl(cost.outputUsd * pricing.usdToBrl)} muted />
            <Row
              label="Transcricao de audio"
              value={formatBrl(cost.transcriptionUsd * pricing.usdToBrl)}
              muted
            />
          </div>

          <div className="border-t border-line pt-3">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-muted">Custo de IA</span>
              <span className="text-xl font-semibold text-ink">{formatBrl(cost.totalBrl)}</span>
            </div>
            <p className="mt-0.5 text-right text-xs text-muted">
              {formatBrl(perConversation)} por conversa
            </p>
          </div>

          <div className="rounded-lg bg-brand/10 p-3">
            <p className="text-xs text-muted">Preco minimo com {margin}% de margem sobre a IA</p>
            <p className="mt-0.5 text-lg font-semibold text-brand">{formatBrl(suggested)}/mes</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              Isto cobre apenas a OpenAI. Some servidor, WhatsApp oficial (se usar), suporte e a
              sua margem de negocio para chegar na mensalidade real.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  hint?: string;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange(Number.isFinite(next) ? Math.min(max, Math.max(min, next)) : min);
        }}
        className="input"
      />
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <span className={muted ? "text-xs text-muted" : "text-sm text-muted"}>{label}</span>
      <span className={muted ? "text-xs text-ink" : "text-sm font-medium text-ink"}>{value}</span>
    </div>
  );
}
