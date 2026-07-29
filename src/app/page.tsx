import { redirect } from "next/navigation";
import { currentActor } from "@/lib/guards";

/// Rota raiz so decide o destino conforme o papel de quem entrou.
export default async function Home() {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  redirect(actor.role === "SUPERADMIN" ? "/admin" : "/inbox");
}
