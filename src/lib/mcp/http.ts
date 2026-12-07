// Le point d'entrée HTTP du serveur MCP (« streamable HTTP », sans session), sans Next : la route
// (src/app/api/mcp/route.ts) lui passe la requête ; les tests aussi.
//
// Avant le protocole : origine (contre le DNS rebinding), taille du corps, limiteur des échecs par adresse,
// puis le jeton porteur (Authorization: Bearer mjt_…). Après : le journal d'audit de chaque appel d'outil
// (jeton, outil, heure, succès), lu dans la requête et la réponse JSON-RPC.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Db } from "@/lib/db/open";
import { bearerOf, clientKey, FailLimiter } from "./core";
import { buildServer } from "./server";
import { logCall, pruneCalls, verifyToken } from "./tokens";

/** Corps JSON-RPC accepté (un appel d'outil est petit). */
export const MAX_BODY = 256 * 1024;

const limiter = new FailLimiter();

export interface McpHttpOptions {
  now?: () => Date;
  /** Limiteur propre (tests) ; sinon celui du process. */
  limiter?: FailLimiter;
}

const jsonError = (status: number, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: status === 401 ? -32001 : -32000, message }, id: null }), { status, headers: { "content-type": "application/json", ...headers } });

/** L'origine d'un navigateur doit être celle du serveur ; un client hors navigateur n'en envoie pas. */
function originOk(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type RpcMessage = { id?: string | number | null; method?: string; params?: { name?: unknown } };
type RpcReply = { id?: string | number | null; error?: { message?: string }; result?: { isError?: boolean; content?: { type: string; text?: string }[] } };

/** Les appels d'outils d'un corps JSON-RPC : id → nom de l'outil. */
function toolCalls(body: unknown): Map<string | number, string> {
  const out = new Map<string | number, string>();
  for (const m of (Array.isArray(body) ? body : [body]) as RpcMessage[]) {
    if (m && m.method === "tools/call" && m.id != null) out.set(m.id, typeof m.params?.name === "string" ? m.params.name : "?");
  }
  return out;
}

export async function handleMcp(db: Db, req: Request, opts: McpHttpOptions = {}): Promise<Response> {
  const now = opts.now ?? (() => new Date());
  const lim = opts.limiter ?? limiter;
  const t0 = Date.now();
  // Sans session : pas de flux GET ni de DELETE de session.
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (!originOk(req)) return jsonError(403, "origine refusée");
  const key = clientKey(req.headers);
  const wait = lim.blocked(key, now().getTime());
  if (wait) return jsonError(429, "trop d'essais : réessaie plus tard", { "retry-after": String(wait) });

  const v = verifyToken(db, bearerOf(req.headers.get("authorization")), now());
  if (!v.ok) {
    lim.fail(key, now().getTime());
    logCall(db, { tokenId: null, tool: "auth", ok: false, error: `${v.error} (${key})` }, now());
    // OAuth 2.1 plus tard : ce même en-tête pourra annoncer `resource_metadata` (docs/mcp.md).
    return jsonError(401, v.error === "jeton manquant" ? "jeton requis : Authorization: Bearer mjt_…" : "jeton refusé", { "www-authenticate": 'Bearer realm="mijote-mcp"' });
  }
  lim.reset(key);

  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return jsonError(413, "requête trop grosse");
  const raw = await req.text();
  if (raw.length > MAX_BODY) return jsonError(413, "requête trop grosse");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonError(400, "JSON invalide");
  }

  const server = buildServer(db, { tokenId: v.token.id, scope: v.token.scope, now });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    const res = await transport.handleRequest(req, { parsedBody: body });
    const calls = toolCalls(body);
    if (!calls.size) return res;
    // Journal : le sort de chaque appel d'outil, lu dans la réponse.
    const text = await res.text();
    let replies: RpcReply[] = [];
    try {
      const parsed = JSON.parse(text) as RpcReply | RpcReply[];
      replies = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      /* réponse non JSON : chaque appel est noté en échec */
    }
    const ms = Date.now() - t0;
    for (const [id, tool] of calls) {
      const r = replies.find((x) => x.id === id);
      const err = !r ? "pas de réponse" : r.error ? r.error.message ?? "erreur" : r.result?.isError ? r.result.content?.find((c) => c.type === "text")?.text ?? "erreur" : null;
      logCall(db, { tokenId: v.token.id, tool, ok: !err, error: err, ms }, now());
    }
    if (Math.random() < 0.02) pruneCalls(db, now());
    return new Response(text, { status: res.status, headers: res.headers });
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}
