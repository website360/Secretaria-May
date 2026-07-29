import type { Channel, ChannelType, MessageType } from "@prisma/client";

/// Credenciais por provedor. Guardadas criptografadas em `Channel.credentials`.
export type EvolutionCredentials = {
  baseUrl: string; // ex: https://evo.minhaempresa.com
  apiKey: string; // AUTHENTICATION_API_KEY global da instancia Evolution
  instanceName: string;
};

/// Evolution Go identifica a instancia pelo proprio token no header `apikey`,
/// entao nao existe nome de instancia no path como na Evolution API.
///
/// O cliente nao preenche nada disto: a instancia e criada pelo sistema no
/// servidor cadastrado em /admin/integracoes (ver `provision`).
export type EvolutionGoCredentials = {
  baseUrl: string; // ex: https://go.minhaempresa.com:8080
  apiKey: string; // token da instancia
  instanceId?: string; // uuid no servidor, usado para apagar a instancia depois
  instanceName?: string; // nome unico gerado na criacao
};

export type ZapiCredentials = {
  instanceId: string;
  instanceToken: string;
  clientToken?: string; // header Client-Token da conta Z-API
};

export type MetaWhatsappCredentials = {
  phoneNumberId: string;
  wabaId?: string;
  accessToken: string;
  verifyToken: string; // usado no handshake GET do webhook da Meta
  appSecret?: string; // valida a assinatura X-Hub-Signature-256
  apiVersion?: string; // default v21.0
};

export type InstagramCredentials = {
  igBusinessId: string; // id da conta profissional do Instagram
  pageId?: string; // pagina do Facebook vinculada
  accessToken: string; // page access token com instagram_manage_messages
  verifyToken: string;
  appSecret?: string;
  apiVersion?: string;
};

export type ChannelCredentials =
  | EvolutionCredentials
  | EvolutionGoCredentials
  | ZapiCredentials
  | MetaWhatsappCredentials
  | InstagramCredentials;

/// Como buscar o arquivo de uma mensagem de midia.
///
/// Cada provedor entrega a midia de um jeito: a Z-API e o Instagram mandam URL
/// direta, a Meta manda um id que precisa ser resolvido com token, e a
/// Evolution exige devolver a chave da mensagem para receber o base64.
export type MediaRef =
  | { kind: "url"; url: string; headers?: Record<string, string> }
  | { kind: "meta"; mediaId: string }
  | { kind: "evolution"; messageKey: Record<string, unknown> }
  /// A Evolution Go ja entrega o arquivo decriptado no proprio webhook.
  /// Nao ha o que baixar depois — o que tambem evita o endpoint de download
  /// deles, que hoje devolve 429.
  | { kind: "inline"; base64: string; mimeType?: string; fileName?: string };

/// Contexto para o indicador de digitacao. A Cloud API da Meta so aceita
/// sinalizar digitacao em resposta a uma mensagem especifica do contato.
export type TypingContext = {
  lastInboundExternalId?: string;
};

export type FetchedMedia = {
  data: Buffer;
  mimeType: string;
  fileName?: string;
  durationSeconds?: number;
};

/// Mensagem recebida ja normalizada, independente do provedor.
export type InboundMessage = {
  /// Identificador do contato no provedor. Para WhatsApp usamos so digitos.
  contactExternalId: string;
  contactName?: string;
  contactPhone?: string;
  contactAvatarUrl?: string;
  /// Id da mensagem no provedor, para deduplicar reentregas de webhook.
  externalId?: string;
  type: MessageType;
  /// Texto da mensagem ou legenda da midia. Para midia sem legenda, uma
  /// descricao curta do tipo ("[audio recebido]").
  content: string;
  mediaUrl?: string;
  mediaMimeType?: string;
  mediaFileName?: string;
  /// Presente sempre que a mensagem tem um arquivo a baixar.
  mediaRef?: MediaRef;
  mediaDurationSeconds?: number;
  timestamp?: Date;
};

/// Atualizacao de status de uma mensagem que enviamos.
export type StatusUpdate = {
  externalId: string;
  status: "SENT" | "DELIVERED" | "READ" | "FAILED";
  failureReason?: string;
};

export type WebhookParseResult = {
  messages: InboundMessage[];
  statuses: StatusUpdate[];
  /// Eventos de conexao (QR lido, desconectado). Aplicados no Channel.
  connection?: { status: "CONNECTED" | "DISCONNECTED" | "ERROR"; externalId?: string; error?: string };
};

export type SendResult = {
  externalId?: string;
};

export type ConnectResult = {
  /// Data URL ou base64 do QR code, quando o provedor usa pareamento.
  qrCode?: string;
  status: "CONNECTED" | "CONNECTING" | "ERROR";
  message?: string;
};

export type OutboundPayload =
  | { kind: "text"; text: string }
  | { kind: "media"; url: string; mimeType?: string; caption?: string; fileName?: string };

export interface ChannelProvider {
  readonly type: ChannelType;
  readonly label: string;
  /// Campos que a UI deve pedir ao cliente ao cadastrar o canal.
  readonly credentialFields: ReadonlyArray<{
    key: string;
    label: string;
    placeholder?: string;
    help?: string;
    secret?: boolean;
    optional?: boolean;
  }>;
  /// Provedores que exigem QR code expoem `connect`.
  readonly supportsQrCode: boolean;

  validateCredentials(raw: Record<string, string>): ChannelCredentials;

  /// Cria a conta do canal no provedor e devolve as credenciais prontas.
  ///
  /// Existe para os provedores que a plataforma hospeda: o cliente escolhe o
  /// canal, digita so o nome, e quem fala com o servidor somos nos. Quando o
  /// provider expoe `provision`, `credentialFields` fica vazio e a tela de
  /// criacao nao pede nada.
  provision?(input: { companyId: string; channelName: string }): Promise<ChannelCredentials>;

  /// Desfaz o `provision`, apagando a conta no provedor. Best-effort: falhar
  /// aqui nao pode impedir a remocao do canal no nosso lado.
  deprovision?(channel: Channel, credentials: ChannelCredentials): Promise<void>;

  send(
    channel: Channel,
    credentials: ChannelCredentials,
    to: string,
    payload: OutboundPayload,
  ): Promise<SendResult>;

  parseWebhook(body: unknown, headers: Headers): WebhookParseResult;

  /// Handshake GET exigido pela Meta. Devolve o challenge ou null.
  verifyWebhook?(credentials: ChannelCredentials, params: URLSearchParams): string | null;

  /// Valida assinatura do corpo do webhook, quando o provedor oferece.
  verifySignature?(credentials: ChannelCredentials, rawBody: string, headers: Headers): boolean;

  /// Baixa o arquivo de uma mensagem de midia. Providers que so entregam URL
  /// publica podem omitir: o registry cai no download generico.
  fetchMedia?(
    channel: Channel,
    credentials: ChannelCredentials,
    ref: MediaRef,
  ): Promise<FetchedMedia>;

  /// Mostra "digitando..." para o contato, quando o provedor suporta.
  /// Best-effort: falhar aqui nunca pode impedir o envio da mensagem.
  sendTyping?(
    channel: Channel,
    credentials: ChannelCredentials,
    to: string,
    state: "on" | "off",
    context?: TypingContext,
  ): Promise<void>;

  /// Inicia o pareamento. Recebe a URL de webhook porque em alguns provedores
  /// (Evolution Go) iniciar a conexao e registrar o webhook sao a mesma
  /// chamada — e so depois dela o QR code passa a existir.
  connect?(
    channel: Channel,
    credentials: ChannelCredentials,
    webhookUrl: string,
  ): Promise<ConnectResult>;
  disconnect?(channel: Channel, credentials: ChannelCredentials): Promise<void>;
  checkStatus?(channel: Channel, credentials: ChannelCredentials): Promise<ConnectResult>;
  /// Registra a URL de webhook no provedor, quando ele permite fazer isso via API.
  registerWebhook?(
    channel: Channel,
    credentials: ChannelCredentials,
    webhookUrl: string,
  ): Promise<void>;
}

export class ChannelError extends Error {
  constructor(
    message: string,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ChannelError";
  }
}
