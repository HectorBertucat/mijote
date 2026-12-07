// Serveur MCP de Mijote (docs/mcp.md) : HTTP « streamable », sans session, jeton porteur créé dans
// Réglages › Accès MCP. Ouvert sans le mot de passe de l'instance (src/lib/auth.ts) : le jeton suffit.
// Le traitement : src/lib/mcp/http.ts. Pas de serveur MCP dans la démo.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { demoEnabled } from "@/lib/demo/core";
import { handleMcp } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(req: Request) {
  if (demoEnabled()) return Response.json({ error: "pas de serveur MCP dans la démo" }, { status: 404 });
  const res = await handleMcp(db, req);
  // Une proposition confirmée se voit aussitôt sur le site.
  if (req.method === "POST" && res.status === 200) revalidatePath("/", "layout");
  return res;
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
