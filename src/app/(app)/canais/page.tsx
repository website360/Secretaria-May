import { prisma } from "@/lib/prisma";
import { hasAtLeast, requireCompanyActor } from "@/lib/guards";
import { getPlanSnapshot } from "@/lib/plan";
import { allProviders, describeChannel } from "@/channels/registry";
import { ChannelManager } from "./channel-manager";

export const metadata = { title: "Canais — Secretaria IA" };
export const dynamic = "force-dynamic";

export default async function ChannelsPage() {
  const actor = await requireCompanyActor();
  const canEdit = hasAtLeast(actor.role, "ADMIN");
  const canDelete = hasAtLeast(actor.role, "OWNER");

  const [channels, snapshot] = await Promise.all([
    prisma.channel.findMany({
      where: { companyId: actor.companyId },
      orderBy: { createdAt: "asc" },
    }),
    getPlanSnapshot(actor.companyId),
  ]);

  const allowed = snapshot?.limits.allowedChannels ?? [];
  const availableProviders = allProviders()
    .filter((provider) => allowed.length === 0 || allowed.includes(provider.type))
    .map((provider) => ({
      type: provider.type,
      label: provider.label,
      supportsQrCode: provider.supportsQrCode,
      credentialFields: [...provider.credentialFields],
    }));

  const limit = snapshot?.limits.maxChannels ?? 0;
  const atLimit = limit >= 0 && channels.length >= limit;

  return (
    <>
      <header className="flex items-start justify-between gap-4 border-b border-line bg-surface px-6 py-4">
        <div>
          <h1 className="page-title">Canais</h1>
          <p className="page-subtitle">
            Conecte o WhatsApp e o Instagram da sua empresa para que a secretaria comece a atender.
          </p>
        </div>
        <p className="shrink-0 text-sm text-muted">
          {channels.length} {limit < 0 ? "canais" : `de ${limit} canais`}
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <ChannelManager
          canEdit={canEdit}
          canDelete={canDelete}
          atLimit={atLimit}
          providers={availableProviders}
          channels={channels.map(describeChannel)}
        />
      </div>
    </>
  );
}
