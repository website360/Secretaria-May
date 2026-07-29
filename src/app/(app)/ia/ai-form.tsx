"use client";

import { useActionState, useState } from "react";
import { AVAILABLE_MODELS, TRANSCRIPTION_MODELS, VISION_MODELS } from "@/ai/models";
import { DAY_KEYS, DAY_LABELS, type BusinessHours } from "@/ai/business-hours";
import { FormMessage, SubmitButton } from "@/components/ui";
import { saveAiAgent, type AiState } from "./actions";

export type AiFormDefaults = {
  name: string;
  persona: string;
  businessInfo: string;
  guidelines: string;
  model: string;
  temperature: number;
  maxTokens: number;
  historyWindow: number;
  greetingMessage: string;
  fallbackMessage: string;
  handoffMessage: string;
  offHoursMessage: string;
  isEnabled: boolean;
  debounceSeconds: number;
  maxTurnsBeforeHandoff: number;
  queueOutsideHours: boolean;
  handoffKeywords: string;
  businessHours: BusinessHours;
  transcribeAudio: boolean;
  analyzeImages: boolean;
  readDocuments: boolean;
  transcriptionModel: string;
  visionModel: string;
  splitLongReplies: boolean;
  simulateTyping: boolean;
  typingCharsPerSecond: number;
  maxTypingDelayMs: number;
};

export function AiAgentForm({
  defaults,
  canEdit,
}: {
  defaults: AiFormDefaults;
  canEdit: boolean;
}) {
  const [state, action] = useActionState<AiState, FormData>(saveAiAgent, {});
  const [temperature, setTemperature] = useState(defaults.temperature);

  return (
    <form action={action} className="space-y-4">
      <fieldset disabled={!canEdit} className="space-y-4">
        <Section
          title="Identidade"
          description="Como a secretaria se apresenta e o tom que ela usa em toda conversa."
        >
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div>
              <label htmlFor="name" className="label">
                Nome da secretaria
              </label>
              <input id="name" name="name" defaultValue={defaults.name} required className="input" />
              <p className="hint">E como ela vai se apresentar ao cliente.</p>
            </div>

            <label className="flex items-end gap-2 pb-1">
              <input
                type="checkbox"
                name="isEnabled"
                defaultChecked={defaults.isEnabled}
                className="h-4 w-4 accent-brand"
              />
              <span className="text-sm text-ink">IA ativa</span>
            </label>
          </div>

          <div>
            <label htmlFor="persona" className="label">
              Personalidade e tom de voz
            </label>
            <textarea
              id="persona"
              name="persona"
              defaultValue={defaults.persona}
              required
              className="textarea"
              placeholder="Ex.: Voce e cordial e objetiva. Trata o cliente pelo primeiro nome, usa linguagem simples e nunca usa girias."
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <div>
              <label htmlFor="businessInfo" className="label">
                Sobre o negocio
              </label>
              <textarea
                id="businessInfo"
                name="businessInfo"
                defaultValue={defaults.businessInfo}
                className="textarea"
                placeholder="Ex.: Somos uma clinica de estetica em Sao Paulo. Os procedimentos mais procurados sao..."
              />
              <p className="hint">
                Contexto geral que entra em toda conversa. Detalhes especificos (precos, politicas,
                FAQ) devem ir para o Treinamento, nao aqui.
              </p>
            </div>

            <div>
              <label htmlFor="guidelines" className="label">
                Regras de atendimento
              </label>
              <textarea
                id="guidelines"
                name="guidelines"
                defaultValue={defaults.guidelines}
                className="textarea"
                placeholder="Ex.: Nunca informe preco sem antes perguntar qual servico. Se o cliente quiser cancelar, transfira para um atendente."
              />
              <p className="hint">O que ela pode e o que ela nao pode fazer.</p>
            </div>
          </div>
        </Section>

        <Section title="Mensagens padrao" description="Textos usados em situacoes especificas.">
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <label htmlFor="greetingMessage" className="label">
                Saudacao
              </label>
              <input
                id="greetingMessage"
                name="greetingMessage"
                defaultValue={defaults.greetingMessage}
                className="input"
                placeholder="Ola! Sou a assistente virtual da..."
              />
            </div>

            <div>
              <label htmlFor="handoffMessage" className="label">
                Ao transferir para um humano
              </label>
              <input
                id="handoffMessage"
                name="handoffMessage"
                defaultValue={defaults.handoffMessage}
                required
                className="input"
              />
            </div>

            <div>
              <label htmlFor="fallbackMessage" className="label">
                Quando nao souber responder
              </label>
              <input
                id="fallbackMessage"
                name="fallbackMessage"
                defaultValue={defaults.fallbackMessage}
                required
                className="input"
              />
            </div>

            <div>
              <label htmlFor="offHoursMessage" className="label">
                Fora do horario de atendimento
              </label>
              <input
                id="offHoursMessage"
                name="offHoursMessage"
                defaultValue={defaults.offHoursMessage}
                className="input"
                placeholder="Estamos fora do horario. Retornamos assim que a equipe voltar."
              />
            </div>
          </div>
        </Section>

        <Section
          title="Audio, imagem e documentos"
          description="O cliente manda um audio ou uma foto e a secretaria entende, em vez de pedir para ele repetir por escrito."
        >
          <div className="grid gap-3 xl:grid-cols-3">
            <Toggle
              name="transcribeAudio"
              defaultChecked={defaults.transcribeAudio}
              label="Ouvir e transcrever audios"
              help="Vale tambem para o audio de videos. Sem isso, a secretaria so ve '[audio recebido]' e nao tem como responder."
            />

            <Toggle
              name="analyzeImages"
              defaultChecked={defaults.analyzeImages}
              label="Ler imagens e prints"
              help="Descreve a foto e transcreve o texto que aparece nela — comprovante, codigo de pedido, print de erro."
            />

            <Toggle
              name="readDocuments"
              defaultChecked={defaults.readDocuments}
              label="Ler documentos (PDF e texto)"
              help="PDF digitalizado, que e so imagem, nao tem texto a extrair; nesse caso a secretaria avisa e pede o dado ou transfere."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="transcriptionModel" className="label">
                Modelo de transcricao
              </label>
              <select
                id="transcriptionModel"
                name="transcriptionModel"
                defaultValue={defaults.transcriptionModel}
                className="input"
              >
                {TRANSCRIPTION_MODELS.map((model) => (
                  <option key={model.value} value={model.value}>
                    {model.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="visionModel" className="label">
                Modelo de leitura de imagem
              </label>
              <select
                id="visionModel"
                name="visionModel"
                defaultValue={defaults.visionModel}
                className="input"
              >
                {VISION_MODELS.map((model) => (
                  <option key={model.value} value={model.value}>
                    {model.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="rounded-lg bg-sky-500/10 px-3 py-2 text-xs leading-relaxed text-sky-700 dark:text-sky-400">
            A transcricao e a descricao ficam visiveis no inbox. Quem assumir o atendimento no meio
            le o que foi dito no audio sem precisar ouvir tudo de novo.
          </p>
        </Section>

        <Section
          title="Naturalidade"
          description="O que separa um atendimento de um formulario automatico."
        >
          <div className="grid gap-3 xl:grid-cols-2">
            <Toggle
              name="splitLongReplies"
              defaultChecked={defaults.splitLongReplies}
              label="Quebrar respostas longas em mensagens curtas"
              help="Uma pessoa manda duas ou tres mensagens, nao um bloco de oito linhas de uma vez."
            />

            <Toggle
              name="simulateTyping"
              defaultChecked={defaults.simulateTyping}
              label="Simular digitacao"
              help="Mostra 'digitando...' e espera o tempo que levaria para escrever aquele texto. Funciona no Evolution, Z-API, WhatsApp Oficial e Instagram."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="typingCharsPerSecond" className="label">
                Velocidade de digitacao
              </label>
              <input
                id="typingCharsPerSecond"
                name="typingCharsPerSecond"
                type="number"
                min={5}
                max={200}
                defaultValue={defaults.typingCharsPerSecond}
                className="input"
              />
              <p className="hint">Caracteres por segundo. 28 e o ritmo de alguem digitando rapido.</p>
            </div>

            <div>
              <label htmlFor="maxTypingDelayMs" className="label">
                Espera maxima por mensagem
              </label>
              <input
                id="maxTypingDelayMs"
                name="maxTypingDelayMs"
                type="number"
                min={500}
                max={20000}
                step={500}
                defaultValue={defaults.maxTypingDelayMs}
                className="input"
              />
              <p className="hint">
                Em milissegundos. Impede que uma resposta longa deixe o cliente esperando demais.
              </p>
            </div>
          </div>
        </Section>

        <Section
          title="Transferencia para humano"
          description="Quando a secretaria deve sair de cena e chamar a equipe."
        >
          <div>
            <label htmlFor="handoffKeywords" className="label">
              Palavras que transferem na hora
            </label>
            <input
              id="handoffKeywords"
              name="handoffKeywords"
              defaultValue={defaults.handoffKeywords}
              className="input"
              placeholder="atendente, humano, falar com alguem"
            />
            <p className="hint">
              Separadas por virgula. Se a mensagem do cliente contiver qualquer uma delas, a
              transferencia acontece sem passar pelo modelo.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="maxTurnsBeforeHandoff" className="label">
                Maximo de respostas automaticas
              </label>
              <input
                id="maxTurnsBeforeHandoff"
                name="maxTurnsBeforeHandoff"
                type="number"
                min={0}
                max={50}
                defaultValue={defaults.maxTurnsBeforeHandoff}
                className="input"
              />
              <p className="hint">0 = sem limite. Acima disso, transfere para a fila.</p>
            </div>

            <div>
              <label htmlFor="debounceSeconds" className="label">
                Espera antes de responder (segundos)
              </label>
              <input
                id="debounceSeconds"
                name="debounceSeconds"
                type="number"
                min={0}
                max={60}
                defaultValue={defaults.debounceSeconds}
                className="input"
              />
              <p className="hint">
                Agrupa mensagens picotadas. Com 6s, ela espera o cliente terminar de escrever antes
                de responder uma vez so.
              </p>
            </div>
          </div>
        </Section>

        <Section
          title="Horario de atendimento humano"
          description="Fora desses horarios a secretaria avisa o cliente antes de transferir."
        >
          <div className="space-y-2">
            {DAY_KEYS.map((day) => {
              const range = defaults.businessHours[day];
              return (
                <div key={day} className="flex items-center gap-3">
                  <label className="flex w-32 shrink-0 items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      name={`hours_${day}_open`}
                      defaultChecked={Boolean(range)}
                      className="h-4 w-4 accent-brand"
                    />
                    {DAY_LABELS[day]}
                  </label>
                  <input
                    type="time"
                    name={`hours_${day}_start`}
                    defaultValue={range?.[0] ?? "08:00"}
                    className="input w-32"
                  />
                  <span className="text-sm text-muted">as</span>
                  <input
                    type="time"
                    name={`hours_${day}_end`}
                    defaultValue={range?.[1] ?? "18:00"}
                    className="input w-32"
                  />
                </div>
              );
            })}
          </div>

          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              name="queueOutsideHours"
              defaultChecked={defaults.queueOutsideHours}
              className="h-4 w-4 accent-brand"
            />
            Manter na fila mesmo fora do horario
          </label>
        </Section>

        <Section
          title="Modelo"
          description="Ajuste fino de custo e criatividade. Os valores padrao atendem a maioria dos casos."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="model" className="label">
                Modelo
              </label>
              <select id="model" name="model" defaultValue={defaults.model} className="input">
                {AVAILABLE_MODELS.map((model) => (
                  <option key={model.value} value={model.value}>
                    {model.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="temperature" className="label">
                Criatividade: {temperature.toFixed(2)}
              </label>
              <input
                id="temperature"
                name="temperature"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={temperature}
                onChange={(event) => setTemperature(Number(event.target.value))}
                className="w-full accent-brand"
              />
              <p className="hint">Mais baixo = respostas mais previsiveis e fieis a base.</p>
            </div>

            <div>
              <label htmlFor="maxTokens" className="label">
                Tamanho maximo da resposta
              </label>
              <input
                id="maxTokens"
                name="maxTokens"
                type="number"
                min={100}
                max={4000}
                step={50}
                defaultValue={defaults.maxTokens}
                className="input"
              />
            </div>

            <div>
              <label htmlFor="historyWindow" className="label">
                Mensagens de historico no contexto
              </label>
              <input
                id="historyWindow"
                name="historyWindow"
                type="number"
                min={4}
                max={60}
                defaultValue={defaults.historyWindow}
                className="input"
              />
              <p className="hint">Mais historico = mais contexto, custo maior por resposta.</p>
            </div>
          </div>
        </Section>
      </fieldset>

      <FormMessage state={state} />

      {canEdit ? (
        <div className="flex justify-end">
          <SubmitButton>Salvar configuracao</SubmitButton>
        </div>
      ) : (
        <p className="text-sm text-muted">
          Somente administradores da empresa podem alterar a configuracao da secretaria.
        </p>
      )}
    </form>
  );
}

function Toggle({
  name,
  label,
  help,
  defaultChecked,
}: {
  name: string;
  label: string;
  help?: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
      />
      <span className="min-w-0">
        <span className="block text-sm text-ink">{label}</span>
        {help ? <span className="mt-0.5 block text-xs leading-relaxed text-muted">{help}</span> : null}
      </span>
    </label>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}
