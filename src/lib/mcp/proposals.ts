// Propositions du serveur MCP : un client n'écrit jamais. Il propose une action typée, la même que celles de
// l'assistant (ACTION_TOOLS, checkAction, executeAction) ou du coach (objectifs : check, applyPatch) ; le code
// la vérifie et la chiffre ; elle attend une confirmation (confirm_proposal, après un geste de la personne
// dans le client, ou le bouton de Réglages › Accès MCP) ; à la confirmation, elle est revérifiée sur les
// données du moment puis exécutée par les fonctions de l'interface. Elle expire au bout de PROPOSAL_TTL_H.
import { randomBytes } from "crypto";
import { and, desc, eq, lte } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/open";
import { mcpProposals } from "@/lib/db/schema";
import { ACTION_TOOLS, checkAction, KIND_LABEL, type ActionInput, type ActionKind, type ActionCard } from "@/lib/assistant/core";
import { executeAction, loadSnapshot, weekStartFor } from "@/lib/assistant/store";
import { isRunAction } from "@/lib/running/actions";
import { ACTIVITY_LABEL, GOAL_LABEL, type Goal } from "@/lib/health/core";
import { applyPatch, check as checkGoal, goalValues } from "@/lib/health/objectives";
import type { GoalProposal } from "@/lib/health/goals";
import { getPerson, listPeople } from "@/lib/health/store";
import { expiresAt, isExpired, McpInputError, userText } from "./core";

export type McpProposal = typeof mcpProposals.$inferSelect;

// ─── Les actions proposables ───

/** Objectifs (ceux du coach de Santé › Objectifs) : seulement ce qui se règle sans le profil de base. */
export const GOAL_ACTION = {
  description:
    "Proposer de changer les objectifs d'une personne (objectif, rythme, protéines, poids visé, échéance). Le code les borne comme pour le coach : rythme −1 à +0,5 %/sem., protéines 1,2–2,4 g/kg, IMC visé sain, cible jamais sous le métabolisme de base.",
  schema: z.object({
    personId: z.string(),
    goal: z.enum(["lose", "maintain", "gain", "recomp"]).optional().describe("lose = perdre du gras, maintain, gain = prendre du muscle, recomp = recomposition"),
    ratePct: z.number().optional().describe("% du poids par semaine, négatif pour perdre"),
    proteinGPerKg: z.number().optional(),
    proteinG: z.number().optional().describe("cible fixe en g/jour, prime sur g/kg"),
    targetWeightKg: z.number().optional(),
    targetDate: z.string().optional().describe("AAAA-MM-JJ"),
    why: z.string().describe("En une phrase : pourquoi ce changement"),
  }),
};

export type ProposalKind = ActionKind | "objectifs";

/** Nom de l'outil MCP de chaque action (anglais, préfixe `propose_`). */
export const PROPOSE_TOOL: Record<ProposalKind, string> = {
  ajouter_recette: "propose_add_recipe_to_week",
  retirer_recette: "propose_remove_recipe_from_week",
  ajouter_habitude: "propose_add_habit",
  retirer_habitude: "propose_remove_habit",
  manger_boite: "propose_eat_box",
  faire_courses: "propose_build_shopping_list",
  course_decaler: "propose_run_move_session",
  course_raccourcir: "propose_run_shorten_session",
  course_remplacer: "propose_run_replace_session",
  course_sorties: "propose_run_sessions_per_week",
  course_decharge: "propose_run_deload_week",
  course_fc: "propose_run_heart_rates",
  objectifs: "propose_update_goals",
};

export const KIND_OF_TOOL = Object.fromEntries(Object.entries(PROPOSE_TOOL).map(([k, v]) => [v, k as ProposalKind])) as Record<string, ProposalKind>;

/** Schéma et description de chaque action (ceux de l'assistant, plus les objectifs). */
export function proposalSpec(kind: ProposalKind) {
  return kind === "objectifs" ? GOAL_ACTION : ACTION_TOOLS[kind];
}

export const PROPOSAL_KINDS = Object.keys(PROPOSE_TOOL) as ProposalKind[];
export const kindLabel = (k: string) => (k === "objectifs" ? "Changer les objectifs" : KIND_LABEL[k as ActionKind] ?? k);

// ─── Vérifier ───

type Checked = ({ ok: true } & ActionCard & { weekStart: string | null }) | { ok: false; reason: string };

const GOAL_FIELDS = ["goal", "ratePct", "proteinGPerKg", "proteinG", "targetWeightKg", "targetDate"] as const;

function showGoal(field: (typeof GOAL_FIELDS)[number], v: unknown): string {
  if (v == null || v === "") return "—";
  switch (field) {
    case "goal":
      return GOAL_LABEL[v as Goal] ?? String(v);
    case "ratePct":
      return `${String(v).replace(".", ",")} %/sem.`;
    case "proteinGPerKg":
      return `${String(v).replace(".", ",")} g/kg`;
    case "proteinG":
      return `${v} g/j`;
    case "targetWeightKg":
      return `${String(v).replace(".", ",")} kg`;
    default:
      return String(v);
  }
}

const GOAL_FIELD_LABEL: Record<(typeof GOAL_FIELDS)[number], string> = { goal: "Objectif", ratePct: "Rythme", proteinGPerKg: "Protéines", proteinG: "Protéines (fixe)", targetWeightKg: "Poids visé", targetDate: "Échéance souhaitée" };

function checkGoals(db: Db, input: z.infer<typeof GOAL_ACTION.schema>): Checked {
  const person = getPerson(db, input.personId);
  if (!person) return { ok: false, reason: "Personne inconnue du foyer." };
  const proposal: GoalProposal = Object.fromEntries(GOAL_FIELDS.filter((f) => input[f] !== undefined).map((f) => [f, input[f]])) as GoalProposal;
  if (!Object.keys(proposal).length) return { ok: false, reason: "Rien à changer." };
  const c = checkGoal(db, person, proposal);
  const before = goalValues(person) as unknown as Record<string, unknown>;
  const lines = GOAL_FIELDS.filter((f) => (c.patch as Record<string, unknown>)[f] !== undefined && (c.patch as Record<string, unknown>)[f] !== before[f]).map((f) => ({ label: GOAL_FIELD_LABEL[f], value: `${showGoal(f, before[f])} → ${showGoal(f, (c.patch as Record<string, unknown>)[f])}` }));
  if (c.patch.activity && c.patch.activity !== person.activity) lines.push({ label: "Activité", value: `${person.activity ? ACTIVITY_LABEL[person.activity] : "—"} → ${ACTIVITY_LABEL[c.patch.activity]}` });
  if (!lines.length) return { ok: false, reason: c.notes.length ? c.notes.join(" ") : "Après vérification, rien ne change." };
  if (c.eta) lines.push({ label: "Échéance réaliste", value: `${c.eta.date} (${c.eta.weeks} sem.)` });
  return { ok: true, title: `Objectifs de ${person.name}`, lines, notes: c.notes, weekStart: null };
}

/** Vérifie une action pour `personId` (la personne qui parle) : même vérification que l'assistant ou le coach. */
export function checkProposal(db: Db, personId: string, kind: ProposalKind, input: Record<string, unknown>, now = new Date(), weekStart?: string | null): Checked {
  if (kind === "objectifs") return checkGoals(db, input as z.infer<typeof GOAL_ACTION.schema>);
  const ws = weekStart ?? weekStartFor(db, null, now);
  const snap = loadSnapshot(db, personId, ws, now);
  const c = checkAction({ kind, ...input } as ActionInput, snap);
  if (!c.ok) return c;
  return { ...c, weekStart: ws };
}

// ─── Proposer ───

const newId = () => `prop_${randomBytes(9).toString("base64url")}`;

/** La personne qui parle : celle donnée, sinon la première du foyer. */
function speaker(db: Db, personId: string | undefined): string {
  if (personId) {
    if (!getPerson(db, personId)) throw new McpInputError(`person_id inconnu : ${personId} (voir l'outil household)`);
    return personId;
  }
  const first = listPeople(db)[0];
  if (!first) throw new McpInputError("le foyer est vide : fais la mise en route dans Mijote");
  return first.id;
}

export interface ProposalView {
  proposal_id: string;
  kind: string;
  status: McpProposal["status"];
  title: string;
  lines: { label: string; value: string }[];
  notes: string[];
  why: string | null;
  person_id: string;
  created_at: string;
  expires_at: string;
  result: string | null;
  link: string | null;
}

export const viewOf = (p: McpProposal): ProposalView => ({
  proposal_id: p.id,
  kind: p.kind,
  status: p.status,
  title: p.card.title,
  lines: p.card.lines,
  notes: p.card.notes,
  why: userText(p.why, 200),
  person_id: p.personId,
  created_at: p.createdAt,
  expires_at: p.expiresAt,
  result: p.result,
  link: p.href,
});

/**
 * Crée une proposition (vérifiée) et la garde en attente. Refusée par la vérification : rien n'est gardé,
 * la raison est rendue. `args` : l'entrée de l'outil, `person_id` compris.
 */
export function propose(db: Db, kind: ProposalKind, args: Record<string, unknown>, tokenId: string | null, now = new Date()): { ok: true; proposal: ProposalView } | { ok: false; reason: string } {
  const { person_id, ...rest } = args as { person_id?: string } & Record<string, unknown>;
  const parsed = proposalSpec(kind).schema.safeParse(rest);
  if (!parsed.success) throw new McpInputError(parsed.error.issues.map((i) => `${i.path.join(".") || "entrée"} : ${i.message}`).join(" ; "));
  const input = parsed.data as Record<string, unknown> & { why: string };
  // Course : les actions sont celles de la personne qui parle. Objectifs : la personne visée.
  const who = speaker(db, person_id ?? (typeof input.personId === "string" && !isRunAction(kind) ? input.personId : undefined));
  const c = checkProposal(db, who, kind, input, now);
  if (!c.ok) return { ok: false, reason: c.reason };
  expire(db, now);
  const id = newId();
  const { why, ...stored } = input;
  db.insert(mcpProposals)
    .values({ id, tokenId, personId: who, kind, input: stored, why: userText(why, 200) ?? "", card: { title: c.title, lines: c.lines, notes: c.notes }, weekStart: c.weekStart, createdAt: now.toISOString(), expiresAt: expiresAt(now) })
    .run();
  return { ok: true, proposal: viewOf(getProposal(db, id)!) };
}

export const getProposal = (db: Db, id: string) => db.select().from(mcpProposals).where(eq(mcpProposals.id, id)).get() ?? null;

/** Passe les propositions échues en « expired ». */
export function expire(db: Db, now = new Date()) {
  db.update(mcpProposals)
    .set({ status: "expired" })
    .where(and(eq(mcpProposals.status, "proposed"), lte(mcpProposals.expiresAt, now.toISOString())))
    .run();
}

export function listProposals(db: Db, opts: { status?: McpProposal["status"]; limit?: number } = {}, now = new Date()): McpProposal[] {
  expire(db, now);
  const q = db.select().from(mcpProposals);
  return (opts.status ? q.where(eq(mcpProposals.status, opts.status)) : q).orderBy(desc(mcpProposals.createdAt)).limit(opts.limit ?? 20).all();
}

// ─── Confirmer, écarter ───

export type Decision = { ok: true; message: string; proposal: ProposalView } | { ok: false; message: string; proposal?: ProposalView };

/** Exécute une proposition en attente, revérifiée sur les données du moment. */
export function confirmProposal(db: Db, id: string, by: "mcp" | "app", now = new Date()): Decision {
  const p = getProposal(db, id);
  if (!p) return { ok: false, message: "Proposition introuvable." };
  if (p.status === "proposed" && isExpired(p, now)) {
    db.update(mcpProposals).set({ status: "expired" }).where(eq(mcpProposals.id, id)).run();
    return { ok: false, message: "Proposition expirée : propose-la de nouveau.", proposal: viewOf(getProposal(db, id)!) };
  }
  if (p.status !== "proposed") return { ok: false, message: p.status === "applied" ? "Déjà appliquée." : `Cette proposition n'est plus en attente (${p.status}).`, proposal: viewOf(p) };
  const kind = p.kind as ProposalKind;
  if (!PROPOSAL_KINDS.includes(kind)) return { ok: false, message: "Action inconnue." };
  const input: Record<string, unknown> = { ...p.input, why: p.why };
  const at = now.toISOString();
  const c = checkProposal(db, p.personId, kind, input, now, p.weekStart);
  if (!c.ok) {
    db.update(mcpProposals).set({ status: "refused", result: c.reason, decidedAt: at, decidedBy: by }).where(eq(mcpProposals.id, id)).run();
    return { ok: false, message: c.reason, proposal: viewOf(getProposal(db, id)!) };
  }
  try {
    let message: string;
    let href: string | undefined;
    if (kind === "objectifs") {
      const person = getPerson(db, p.personId)!;
      const proposal = Object.fromEntries(GOAL_FIELDS.filter((f) => input[f] !== undefined).map((f) => [f, input[f]])) as GoalProposal;
      applyPatch(db, person.id, checkGoal(db, person, proposal).patch);
      message = "Objectifs enregistrés : la cible suit.";
      href = "/sante/objectifs";
    } else {
      ({ message, href } = executeAction(db, p.personId, { kind, ...input } as ActionInput, c.weekStart ?? weekStartFor(db, null, now), now));
    }
    // Seule une proposition encore en attente passe à « appliquée » (deux confirmations simultanées : une seule compte).
    db.update(mcpProposals)
      .set({ status: "applied", result: message, href: href ?? null, card: { title: c.title, lines: c.lines, notes: c.notes }, decidedAt: at, decidedBy: by })
      .where(and(eq(mcpProposals.id, id), eq(mcpProposals.status, "proposed")))
      .run();
    return { ok: true, message, proposal: viewOf(getProposal(db, id)!) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Action impossible." };
  }
}

export function dismissProposal(db: Db, id: string, by: "mcp" | "app", now = new Date()): Decision {
  const p = getProposal(db, id);
  if (!p) return { ok: false, message: "Proposition introuvable." };
  if (p.status !== "proposed") return { ok: false, message: `Cette proposition n'est plus en attente (${p.status}).`, proposal: viewOf(p) };
  db.update(mcpProposals).set({ status: "dismissed", decidedAt: now.toISOString(), decidedBy: by }).where(eq(mcpProposals.id, id)).run();
  return { ok: true, message: "Proposition écartée.", proposal: viewOf(getProposal(db, id)!) };
}
