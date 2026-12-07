// Jetons d'accès MCP et journal d'audit, côté base. Un jeton se crée dans Réglages › Accès MCP : il est
// montré une fois, seule son empreinte est gardée. Révoquer pose `revokedAt` (le journal garde le lien).
import { randomUUID } from "crypto";
import { and, desc, eq, isNull, lt } from "drizzle-orm";
import type { Db } from "@/lib/db/open";
import { mcpCalls, mcpTokens } from "@/lib/db/schema";
import { hashToken, newToken, tokenPrefix, userText, type Scope } from "./core";

export type McpToken = typeof mcpTokens.$inferSelect;

/** Crée un jeton : renvoie sa ligne et le jeton en clair (à montrer une seule fois). */
export function createToken(db: Db, name: string, scope: Scope, now = new Date()): { token: string; row: McpToken } {
  const label = userText(name, 60);
  if (!label) throw new Error("Donne un nom au jeton (le client qui l'utilisera).");
  if (scope !== "read" && scope !== "write") throw new Error("Portée inconnue.");
  const token = newToken();
  const id = randomUUID();
  db.insert(mcpTokens).values({ id, name: label, hash: hashToken(token), prefix: tokenPrefix(token), scope, createdAt: now.toISOString() }).run();
  return { token, row: db.select().from(mcpTokens).where(eq(mcpTokens.id, id)).get()! };
}

export const listTokens = (db: Db) => db.select().from(mcpTokens).orderBy(desc(mcpTokens.createdAt)).all();

export function revokeToken(db: Db, id: string, now = new Date()): boolean {
  return db.update(mcpTokens).set({ revokedAt: now.toISOString() }).where(and(eq(mcpTokens.id, id), isNull(mcpTokens.revokedAt))).run().changes > 0;
}

/** La dernière utilisation n'est réécrite qu'une fois par minute au plus. */
const TOUCH_MS = 60_000;

export type Verified = { ok: true; token: McpToken } | { ok: false; error: string };

/** Le jeton présenté → sa ligne, s'il existe et n'est pas révoqué. Note la dernière utilisation. */
export function verifyToken(db: Db, token: string | null, now = new Date()): Verified {
  if (!token) return { ok: false, error: "jeton manquant" };
  const row = db.select().from(mcpTokens).where(eq(mcpTokens.hash, hashToken(token))).get();
  if (!row) return { ok: false, error: "jeton inconnu" };
  if (row.revokedAt) return { ok: false, error: "jeton révoqué" };
  if (!row.lastUsedAt || now.getTime() - Date.parse(row.lastUsedAt) > TOUCH_MS) {
    db.update(mcpTokens).set({ lastUsedAt: now.toISOString() }).where(eq(mcpTokens.id, row.id)).run();
  }
  return { ok: true, token: row };
}

// ─── Journal d'audit ───

/** Gardé 90 jours. */
export const AUDIT_DAYS = 90;

export function logCall(db: Db, e: { tokenId: string | null; tool: string; ok: boolean; error?: string | null; ms?: number | null }, now = new Date()) {
  db.insert(mcpCalls)
    .values({ tokenId: e.tokenId, tool: e.tool.slice(0, 80), at: now.toISOString(), ok: e.ok, error: e.error ? e.error.slice(0, 300) : null, ms: e.ms ?? null })
    .run();
}

export function pruneCalls(db: Db, now = new Date()) {
  const before = new Date(now.getTime() - AUDIT_DAYS * 86_400_000).toISOString();
  db.delete(mcpCalls).where(lt(mcpCalls.at, before)).run();
}

export const listCalls = (db: Db, limit = 30) =>
  db
    .select({ id: mcpCalls.id, tool: mcpCalls.tool, at: mcpCalls.at, ok: mcpCalls.ok, error: mcpCalls.error, ms: mcpCalls.ms, token: mcpTokens.name })
    .from(mcpCalls)
    .leftJoin(mcpTokens, eq(mcpTokens.id, mcpCalls.tokenId))
    .orderBy(desc(mcpCalls.id))
    .limit(limit)
    .all();
