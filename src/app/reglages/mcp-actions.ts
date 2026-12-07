"use server";

// Réglages › Accès MCP : créer et révoquer un jeton, confirmer ou écarter une proposition d'un client MCP
// (src/lib/mcp, docs/mcp.md). Une proposition confirmée ici suit le même chemin que confirm_proposal.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { confirmProposal, dismissProposal } from "@/lib/mcp/proposals";
import { createToken, revokeToken } from "@/lib/mcp/tokens";
import { demoEnabled } from "@/lib/demo/core";

export type McpTokenState = { ok: boolean; message: string; token?: string } | null;

export async function createMcpTokenAction(_: McpTokenState, f: FormData): Promise<McpTokenState> {
  if (demoEnabled()) return { ok: false, message: "Pas de serveur MCP dans la démo." };
  try {
    const scope = String(f.get("scope") ?? "") === "write" ? "write" : "read";
    const { token, row } = createToken(db, String(f.get("name") ?? ""), scope);
    revalidatePath("/reglages");
    return { ok: true, message: `Jeton « ${row.name} » créé. Copie-le maintenant : il ne sera plus affiché.`, token };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Création impossible." };
  }
}

export async function revokeMcpTokenAction(id: string): Promise<{ ok: boolean; message: string }> {
  const ok = revokeToken(db, id);
  revalidatePath("/reglages");
  return { ok, message: ok ? "Jeton révoqué." : "Jeton introuvable ou déjà révoqué." };
}

export async function decideMcpProposalAction(id: string, confirm: boolean): Promise<{ ok: boolean; message: string }> {
  const r = confirm ? confirmProposal(db, id, "app") : dismissProposal(db, id, "app");
  revalidatePath("/", "layout");
  return { ok: r.ok, message: r.message };
}
