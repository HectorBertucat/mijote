// À quel point les muscles travaillent à chaque étape du tempo : ils s'allument en montant, un peu moins en
// descendant, et tiennent pendant les pauses. Des ordres de grandeur pour l'affichage, pas des mesures : les
// études EMG (squat, soulevé de terre roumain) trouvent la phase de montée plus forte que la descente pour tous
// les muscles mesurés ; les pauses dans la position dure restent hautes, les positions verrouillées basses.
// docs/sport.md § Les figures en 3D. Module pur.
import type { Motion } from "./motion";

export type EffortKind = "monte" | "descend" | "tient" | "souffle";
export interface StepEffort { kind: EffortKind; /** De 0 à 1. */ effort: number }

/** Le geste commence par l'effort (tirer, pousser) au lieu de la descente. */
const LIFT_FIRST = new Set(["row", "rowPause", "jRow", "floorpress", "press", "curl", "triceps", "jBridge", "bwBridge", "jBandRow", "jSeatedPress", "bwTableRow", "jSideLeg"]);
/** Bras tendus en fin de geste : les articulations portent, les muscles soufflent. */
const LOCKED = new Set(["floorpress", "press", "triceps", "jSeatedPress"]);
const STEADY = new Set(["plank", "jPlank", "jLatWalk"]);
const LEVEL: Record<EffortKind, number> = { monte: 1, descend: 0.7, tient: 0.85, souffle: 0.3 };

export function stepEfforts(ex: string, m: Motion): StepEffort[] {
  if (ex === "swing" && m.steps.length === 4) return [{ kind: "descend", effort: 0.55 }, { kind: "monte", effort: 1 }, { kind: "souffle", effort: 0.6 }, { kind: "souffle", effort: 0.35 }];
  const first = LIFT_FIRST.has(ex);
  let from = m.steps[m.steps.length - 1]?.to ?? 0;
  return m.steps.map((s) => {
    const away = s.to - from; // vers la position la plus loin du départ (+), ou retour (−)
    const kind: EffortKind = STEADY.has(ex) ? "tient" : away === 0 ? (s.to === 0 ? (ex === "floorpress" ? "tient" : "souffle") : first && LOCKED.has(ex) ? "souffle" : "tient") : away > 0 === first ? "monte" : "descend";
    from = s.to;
    return { kind, effort: LEVEL[kind] };
  });
}
