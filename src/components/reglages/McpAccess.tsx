"use client";

// Réglages › Accès MCP : l'adresse du serveur, les jetons (créer, voir la dernière utilisation, révoquer), les
// propositions des clients en attente (confirmer ou écarter d'un geste) et les derniers appels. Le jeton
// n'est montré qu'une fois, juste après sa création.
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Pill } from "@/components/ui";
import { createMcpTokenAction, decideMcpProposalAction, revokeMcpTokenAction, type McpTokenState } from "@/app/reglages/mcp-actions";

export interface McpTokenView {
  id: string;
  name: string;
  prefix: string;
  scope: "read" | "write";
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface McpProposalView {
  id: string;
  title: string;
  lines: { label: string; value: string }[];
  notes: string[];
  why: string;
  token: string | null;
  expiresAt: string;
}

export interface McpCallView {
  id: number;
  tool: string;
  at: string;
  ok: boolean;
  token: string | null;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais");

function CopyToken({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="grid gap-2 rounded-[8px] border border-line-strong bg-surface-2 p-4">
      <code className="select-all break-all text-small text-ink">{token}</code>
      <div>
        <Button
          icon="copy"
          variant="primary"
          size="sm"
          state={done ? "done" : "idle"}
          doneLabel="Copié"
          onClick={() =>
            navigator.clipboard
              .writeText(token)
              .then(() => setDone(true))
              .catch(() => {})
          }
        >
          Copier le jeton
        </Button>
      </div>
    </div>
  );
}

export function McpAccess({ tokens, proposals, calls }: { tokens: McpTokenView[]; proposals: McpProposalView[]; calls: McpCallView[] }) {
  const router = useRouter();
  const [url, setUrl] = useState("/api/mcp");
  useEffect(() => setUrl(`${window.location.origin}/api/mcp`), []);
  const [state, create, creating] = useActionState<McpTokenState, FormData>(createMcpTokenAction, null);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const act = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      setMessage({ ok: r.ok, text: r.message });
      router.refresh();
    });
  const live = tokens.filter((t) => !t.revokedAt);

  return (
    <div className="grid gap-10">
      <p className="max-w-[60ch] text-small text-ink-2">
        Adresse du serveur : <code className="select-all rounded-[6px] bg-surface-2 px-2 py-1">{url}</code>. Un client envoie son jeton dans l’en-tête{" "}
        <code className="rounded-[6px] bg-surface-2 px-1">Authorization: Bearer …</code>. Il lit le foyer, la semaine, les courses, le journal, Santé et le sport ; avec un jeton « lecture et propositions », il propose aussi des
        actions, qui ne s’appliquent qu’une fois confirmées.
      </p>

      {proposals.length > 0 && (
        <div className="grid gap-4">
          <h3 className="text-h3">Propositions en attente</h3>
          <ul className="grid gap-4">
            {proposals.map((p) => (
              <li key={p.id} className="grid gap-3 border-l-2 border-accent pl-4">
                <p className="font-bold">{p.title}</p>
                {p.why && <p className="text-small text-ink-2">{p.why}</p>}
                {p.lines.length > 0 && (
                  <dl className="grid gap-1 text-small sm:grid-cols-[auto_1fr] sm:gap-x-4">
                    {p.lines.map((l, i) => (
                      <div key={i} className="contents">
                        <dt className="text-ink-2">{l.label}</dt>
                        <dd className="num">{l.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {p.notes.map((n, i) => (
                  <p key={i} className="text-small text-warn-ink">
                    {n}
                  </p>
                ))}
                <p className="text-small text-faint">
                  {p.token ? `Proposée par « ${p.token} »` : "Proposée par un client MCP"} · expire le {when(p.expiresAt)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" icon="check" disabled={pending} onClick={() => act(() => decideMcpProposalAction(p.id, true))}>
                    Confirmer
                  </Button>
                  <Button size="sm" variant="quiet" icon="x" disabled={pending} onClick={() => act(() => decideMcpProposalAction(p.id, false))}>
                    Écarter
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4">
        <h3 className="text-h3">Jetons</h3>
        {live.length ? (
          <ul className="grid gap-3">
            {live.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                <div className="grid gap-1">
                  <p className="font-bold">
                    {t.name} <code className="ml-1 text-small font-normal text-faint">{t.prefix}…</code>
                  </p>
                  <p className="text-small text-ink-2">
                    <Pill tone={t.scope === "write" ? "warn" : "ok"}>{t.scope === "write" ? "lecture et propositions" : "lecture"}</Pill> · créé le {when(t.createdAt)} · dernière utilisation : {when(t.lastUsedAt)}
                  </p>
                </div>
                <Button size="sm" variant="danger" icon="trash" disabled={pending} onClick={() => act(() => revokeMcpTokenAction(t.id))}>
                  Révoquer
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-small text-ink-2">Aucun jeton : le serveur MCP refuse tout appel.</p>
        )}
        {message && (
          <p role="status" className={`text-small font-bold ${message.ok ? "text-ok-ink" : "text-ko-ink"}`}>
            {message.text}
          </p>
        )}
      </div>

      <form action={create} className="grid gap-4">
        <h3 className="text-h3">Nouveau jeton</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom" help="Le client qui l’utilisera, pour le reconnaître dans le journal.">
            {(id, d) => <Input id={id} aria-describedby={d} name="name" maxLength={60} required placeholder="Mon assistant" />}
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-small font-bold">Portée</legend>
            <label className="flex min-h-tap items-center gap-2 text-body">
              <input type="radio" name="scope" value="read" defaultChecked className="accent-[var(--c-accent)]" /> Lecture seule
            </label>
            <label className="flex min-h-tap items-center gap-2 text-body">
              <input type="radio" name="scope" value="write" className="accent-[var(--c-accent)]" /> Lecture et propositions
            </label>
          </fieldset>
        </div>
        <div>
          <Button type="submit" icon="plus" state={creating ? "loading" : "idle"} loadingLabel="Création…">
            Créer le jeton
          </Button>
        </div>
        {state && !state.ok && (
          <p role="alert" className="text-small font-bold text-ko-ink">
            {state.message}
          </p>
        )}
        {state?.ok && state.token && (
          <div className="grid gap-2">
            <p role="status" className="text-small font-bold text-ok-ink">
              {state.message}
            </p>
            <CopyToken token={state.token} />
          </div>
        )}
      </form>

      {calls.length > 0 && (
        <details className="group">
          <summary className="min-h-tap cursor-pointer text-small font-bold text-ink-2 hover:text-ink">Derniers appels ({calls.length})</summary>
          <ul className="mt-3 grid gap-1 text-small">
            {calls.map((c) => (
              <li key={c.id} className="flex flex-wrap gap-x-3">
                <span className="num text-faint">{when(c.at)}</span>
                <span className={c.ok ? "text-ink" : "text-ko-ink"}>{c.tool}</span>
                <span className="text-ink-2">{c.token ?? "sans jeton valide"}</span>
                {!c.ok && <span className="text-ko-ink">échec</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
